// Reporting an answer that shouldn't have been given.
import { useState } from "react";
import { KeyboardAvoidingView, Modal, ScrollView, View } from "react-native";
import { REPORT_REASONS, reportText, sendReport, type ChatMessage } from "@crewbit/shared";
import { streamingFetch } from "../runtime";
import { REPORT_TO, VERSION } from "../store";
import { Text } from "../text";
import { Button, Chip, Field, Input, Row, Title, useTheme } from "../ui";

export function ReportAnswer({ message, onClose, onSent }: { message: ChatMessage; onClose: () => void; onSent: () => void }) {
  const t = useTheme();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState<"" | "sending" | "sent">("");
  const [problem, setProblem] = useState("");
  const report = { reason, note, answer: message.text, model: message.model ?? "", app: `Thingkin ${VERSION}` };
  const send = async () => {
    setState("sending");
    setProblem("");
    try {
      await sendReport(streamingFetch, REPORT_TO, report);
      setState("sent");
      onSent();
    } catch (err) {
      setState("");
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "#0008" }}>
        <View style={{ backgroundColor: t.panel, borderTopLeftRadius: t.r, borderTopRightRadius: t.r, padding: 20, paddingBottom: 32, maxHeight: "88%", gap: 14 }}>
          <Title size={21}>{state === "sent" ? "Report sent" : "Report this answer"}</Title>
          {state === "sent" ? (
            <>
              <Text style={{ color: t.muted, lineHeight: 21 }}>Thank you. We read every report.</Text>
              <Button title="Done" kind="primary" onPress={onClose} />
            </>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
              <Row>
                {REPORT_REASONS.map((r) => (
                  <Chip key={r.id} label={r.label} selected={reason === r.id} onPress={() => setReason(r.id)} />
                ))}
              </Row>
              <Field label="Anything to add (optional)">
                <Input value={note} onChangeText={setNote} maxLength={1000} multiline />
              </Field>
              {reason ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ color: t.muted, fontSize: 13 }}>This is all that is sent, to the people who make Thingkin:</Text>
                  <Text numberOfLines={9} style={{ color: t.text, fontSize: 13, lineHeight: 18, backgroundColor: t.panel2, borderRadius: Math.min(t.r, 12), padding: 12 }}>
                    {reportText(report)}
                  </Text>
                </View>
              ) : null}
              {problem ? <Text style={{ color: t.danger }}>{problem}</Text> : null}
              <Row>
                <Button title={state === "sending" ? "Sending…" : "Send report"} kind="primary" disabled={!reason || state === "sending"} onPress={() => void send()} />
                <Button title="Cancel" onPress={onClose} />
              </Row>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
