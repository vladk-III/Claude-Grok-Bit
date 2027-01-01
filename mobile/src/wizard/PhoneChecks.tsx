// What Android needs to be told so Thingkin can work with the phone locked.
import { useEffect, useState } from "react";
import { llama } from "../../modules/llama-cluster";
import { askForNotifications, notificationsAllowed } from "../background";
import { CheckRow } from "./Wizard";

function read() {
  const w = llama?.workerStatus();
  return { notifications: notificationsAllowed(), battery: w?.batteryUnrestricted, charging: w?.charging };
}

export function PhoneChecks({ charging }: { charging?: boolean }) {
  const [s, setS] = useState(read);
  // The answers are given in Android's own windows, so keep looking.
  useEffect(() => {
    const id = setInterval(() => setS(read()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <>
      <CheckRow
        ok={s.notifications}
        title="Notifications"
        help="Shows what it's doing and when it's done."
        action="Allow"
        onPress={() => void askForNotifications()}
      />
      {s.battery !== undefined && (
        <CheckRow
          ok={s.battery}
          title="Unrestricted battery use"
          help="Or Android slows Thingkin down when the screen is off."
          action="Allow"
          onPress={() => llama!.requestBatteryUnrestricted()}
        />
      )}
      {charging && s.charging !== undefined && (
        <CheckRow ok={s.charging} title="Charging" help={s.charging ? "Leave it plugged in overnight." : "Plug this phone in for the night."} />
      )}
    </>
  );
}
