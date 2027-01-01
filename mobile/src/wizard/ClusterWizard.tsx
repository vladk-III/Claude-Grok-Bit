// Guided phone cluster setup: one flow for the phone that runs the model, one
// for a phone that helps it, both up to working overnight with the screen locked.
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "../text";
import { CLUSTER_HELPER_STEPS, CLUSTER_MAIN_STEPS, clusterStepIssue, findModels, newId, soloCrew, type ClusterProgress } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { FindHelpers, HelperList, Note, PrivateNetwork, ScanCode, WifiCode } from "../components/cluster";
import { addLocalAgent, ensureLocalProvider } from "../local/agent";
import { devicesOf, skippedHelpers, trustHelpersAgain } from "../local/cluster";
import { choiceOf, useThisPhone } from "../components/ModelFinder";
import { LOCAL_PROVIDER_ID, cancelDownload, downloadGguf, downloadedGguf, warmUp, type GgufChoice, type GgufModel } from "../local/gguf";
import { useCluster, type ClusterRole } from "../local/useCluster";
import type { Nav } from "../nav";
import { Button, useTheme } from "../ui";
import { PhoneChecks } from "./PhoneChecks";
import { PickCard, Wizard } from "./Wizard";

const nameOf = (file: string) => file.replace(/\.gguf$/i, "");

export function ClusterWizard({ app, nav, role, onDone }: { app: CrewbitState; nav: Nav; role: ClusterRole; onDone: () => void }) {
  const t = useTheme();
  const c = useCluster();
  const phone = useThisPhone();
  const steps = role === "main" ? CLUSTER_MAIN_STEPS : CLUSTER_HELPER_STEPS;
  const [step, setStep] = useState(0);
  const [link, setLink] = useState<ClusterProgress["link"]>(null);
  const [when, setWhen] = useState<ClusterProgress["when"]>(null);
  const [model, setModel] = useState<string | null>(null);
  const [models, setModels] = useState<GgufModel[]>([]);
  const [download, setDownload] = useState<{ file: string; progress: number } | null>(null);
  const [test, setTest] = useState<{ text: string; ok?: boolean } | null>(null);
  useEffect(() => {
    void downloadedGguf().then(setModels);
  }, []);
  if (!c.settings) return null;

  // Some that fit on each device, for agents side by side, and the best that only fit on all together.
  const room = devicesOf(c.settings.workers).map((d) => d.roomMb);
  const each = Math.min(...room.filter((mb) => mb > 1500));
  const together = room.reduce((a, b) => a + b, 0);
  const offers = phone ? findModels({}, phone).filter((o) => o.model.terms !== "personal") : [];
  const choices = [
    ...offers.filter((o) => o.needMb <= each).slice(0, 3).map((o) => ({ ...choiceOf(o), note: room.length > 1 ? "A copy on each device: Things work side by side" : o.model.note })),
    ...offers.filter((o) => !o.fits && o.needMb <= together).slice(-2).map((o) => ({ ...choiceOf(o), note: "Only fits on your devices together" })),
  ];

  const progress: ClusterProgress = {
    link,
    onWifi: !!c.ip,
    helpers: c.settings.workers.length,
    model,
    when,
    sharing: !!c.sharing,
  };

  const get = async (choice: GgufChoice) => {
    c.setStatus("");
    setDownload({ file: choice.file, progress: 0 });
    try {
      await downloadGguf(choice, (p) => setDownload({ file: choice.file, progress: p }));
      ensureLocalProvider(app);
      setModel(choice.file);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      c.setStatus(/cancel/i.test(msg) ? "Download cancelled." : msg);
    } finally {
      setDownload(null);
      setModels(await downloadedGguf());
    }
  };

  const tryIt = async () => {
    setTest({ text: "Loading…" });
    trustHelpersAgain();
    try {
      const { ready, shared } = await warmUp(model!, { onProgress: (p) => setTest({ text: `Loading ${Math.round(p * 100)}%` }), onStatus: (text) => setTest({ text: `${text}…` }) });
      const missing = skippedHelpers();
      setTest(
        missing.length
          ? { ok: false, text: `${missing.join(", ")} didn't answer. Check that it's on, sharing and on the same Wi-Fi.` }
          : { ok: true, text: shared
                ? `✓ It works. Shared as: ${shared}`
                : ready.length > 1
                  ? `✓ It works. ${ready.join(", ")} each have their own copy, so ${ready.length} Things can work at the same time.`
                  : `✓ It works, on ${ready[0]} alone. Your other devices have too little memory for a copy of their own.` },
      );
    } catch (err) {
      setTest({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const chat = () => {
    const agent =
      app.agents.find((a) => a.provider === LOCAL_PROVIDER_ID && a.model === model) ??
      addLocalAgent(app, model!, { tagline: "Runs on your devices together", webSearch: true });
    const solo = soloCrew(agent, app.crews, newId("crew"));
    if (solo.isNew) app.saveCrew(solo.crew);
    app.newConversation(solo.crew.id);
    onDone();
    nav.go("chat");
  };

  const content = () => {
    switch (steps[step].id) {
      case "link":
        return (
          <>
            <PickCard wide selected={link === "wifi"} onPress={() => setLink("wifi")} icon="🏠" title="Home Wi-Fi" subtitle="Best overnight. Phones and computers can help, and find each other again by themselves." />
            <PickCard wide selected={link === "private"} onPress={() => setLink("private")} icon="📡" title="Private network" subtitle="Works anywhere, no router needed. Only while Thingkin is open on the phones." />
            {link === "wifi" && !c.ip && <Note color={t.accent}>This phone isn't on Wi-Fi.</Note>}
          </>
        );
      case "helpers":
        return (
          <>
            <HelperList c={c} />
            {link === "private" ? (
              <PrivateNetwork c={c} />
            ) : (
              <>
                <Text style={{ color: t.text, fontWeight: "600" }}>Add a phone</Text>
                <Note>On that phone: Thingkin → Local AI → Let this phone help another one. Then scan this code.</Note>
                <WifiCode c={c} />
                <Text style={{ color: t.text, fontWeight: "600" }}>Add a computer</Text>
                <FindHelpers c={c} />
              </>
            )}
          </>
        );
      case "model":
        return (
          <>
            {models.map((m) => (
              <PickCard key={m.file} wide selected={model === m.file} onPress={() => setModel(m.file)} icon="🧠" title={nameOf(m.file)} subtitle={`Downloaded · ${(m.sizeBytes / 1e9).toFixed(1)} GB`} />
            ))}
            {choices.filter((x) => !models.some((m) => m.file === x.file)).map((x) => (
              <PickCard
                key={x.file}
                wide
                dashed
                onPress={() => !download && void get(x)}
                icon="⬇️"
                title={nameOf(x.file)}
                subtitle={download?.file === x.file ? `Downloading ${Math.round(download.progress * 100)}%` : `Tap to download · ${(x.sizeBytes / 1e9).toFixed(1)} GB${x.note ? ` · ${x.note}` : ""}`}
              />
            ))}
            {download && <Button title="Cancel download" kind="danger" onPress={() => void cancelDownload()} />}
          </>
        );
      case "night":
        return (
          <>
            <PhoneChecks charging />
            {link === "private" && <Note color={t.accent}>The private network ends when Thingkin closes on a phone. For helping overnight, go back and choose home Wi-Fi.</Note>}
            <Text style={{ color: t.text, fontWeight: "600" }}>On each helper</Text>
            <Note>📱 Android phone: choose "Overnight" in its setup, plug it in, then lock it.</Note>
            <Note>💻 Computer: leave the Thingkin Helper window open. It keeps the computer awake; you can lock it. Laptop: plugged in, lid open.</Note>
            <Note>iPhone and iPad can't help while locked: iOS pauses apps then.</Note>
          </>
        );
      case "done":
        return (
          <>
            <HelperList c={c} />
            <Button title="Test it now" disabled={!!test && test.ok === undefined} onPress={() => void tryIt()} />
            {test && <Note color={test.ok ? t.ok : test.ok === false ? t.danger : undefined}>{test.text}</Note>}
            <Note>To have it work at night, make a routine and pick the Thing that uses {nameOf(model ?? "")}.</Note>
          </>
        );
      case "when":
        return (
          <>
            <PickCard
              wide
              selected={when === "night"}
              onPress={() => {
                setWhen("night");
                c.setOvernight(true);
              }}
              icon="🌙"
              title="Overnight, and whenever it's charging"
              subtitle="Works with the screen locked. Pauses when you unplug it, and carries on when it charges again."
            />
            <PickCard
              wide
              selected={when === "now"}
              onPress={() => {
                setWhen("now");
                c.setOvernight(false);
              }}
              icon="☀️"
              title="Only now, with Thingkin open"
              subtitle="Fastest. The screen stays on until you stop."
            />
          </>
        );
      case "join":
        return c.sharing ? (
          <Text style={{ color: t.ok, fontWeight: "600" }}>✓ This phone is sharing.</Text>
        ) : (
          <>
            <ScanCode c={c} />
            <Button title="Share on this Wi-Fi without a code" onPress={c.share} />
          </>
        );
      default:
        return (
          <>
            <Note color={t.ok}>✓ {c.worker?.peer ? `Helping ${c.worker.peer}` : "Ready. It starts helping when the main phone loads a model."}</Note>
            <PhoneChecks charging={when === "night"} />
            {when === "night" ? (
              <Note>You can lock this phone now. It also carries on after a restart. To stop, use the button in its notification or under Local AI.</Note>
            ) : (
              <Note>Leave Thingkin open on this phone.</Note>
            )}
          </>
        );
    }
  };

  return (
    <Wizard
      title={role === "main" ? "Phone cluster" : "Help another phone"}
      steps={steps}
      step={step}
      setStep={setStep}
      issue={(id) => clusterStepIssue(id, progress)}
      onCancel={onDone}
      finish={
        role === "main" ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title="Done" onPress={onDone} />
            <View style={{ flex: 1 }}>
              <Button title="Chat with it" kind="primary" onPress={chat} />
            </View>
          </View>
        ) : (
          <Button title="Done" kind="primary" onPress={onDone} />
        )
      }
    >
      {content()}
      {c.status ? <Note color={/^✓/.test(c.status) ? t.ok : t.accent}>{c.status}</Note> : null}
    </Wizard>
  );
}
