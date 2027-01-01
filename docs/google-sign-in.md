# One-tap "Sign in with Google"

Google only lets an app read Gmail and edit Docs once someone has registered the app with
them. That is one person's job, once: after it, everyone who uses this copy of Thingkin just
taps **Sign in with Google**. It's free and needs no payment card.

Until it's done, Thingkin shows the longer way, where each person makes a key of their own.

## What to do (on a computer)

1. Open [Google Cloud](https://console.cloud.google.com/projectcreate), sign in, and make a project
   called `Thingkin`.
2. Switch on these four, with that project selected: [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com),
   [Calendar](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com),
   [Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com) and
   [Docs](https://console.cloud.google.com/apis/library/docs.googleapis.com).
3. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and press **Get started**.
   App name `Thingkin`, your email address, audience **External**.
4. Under **Audience**, press **Publish app**. (If it stays on "Testing", Google signs everyone out after 7 days.)
5. Under **Clients**, make three clients:

   | Type | Fill in |
   |---|---|
   | Android | Package name `com.crewbit.app`, SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` |
   | iOS | Bundle ID `com.crewbit.app` |
   | Web application | JavaScript origin `https://vladk-iii.github.io`, redirect URI `https://vladk-iii.github.io/Claude-Grok-Bit/oauth.html` |

6. Put the iOS and web client IDs in `shared/src/google-client.json`, and set `android` to `true`:

   ```json
   {
     "android": true,
     "ios": "1234-abc.apps.googleusercontent.com",
     "web": "1234-xyz.apps.googleusercontent.com"
   }
   ```

   These IDs aren't secrets. The web client's *secret* isn't needed: never put it here.

Push that, and the next builds have the button.

## Good to know

- Everyone sees **"Google hasn't verified this app"** once: *Advanced → Go to Thingkin*. Removing that
  warning, or having more than 100 people sign in, takes Google's own review, which for Gmail includes a
  security check by an outside company. Work and school accounts may refuse unverified apps altogether.
- Android renews the sign-in by itself, and so does the iPhone app. In a browser it lasts an hour.
- The SHA-1 belongs to the key the Android app is signed with, which is the public test key every
  Expo project has. It has to change if the app gets a signing key of its own, for example for the Play Store.
- Google Keep notes can't be connected: Google offers no access to them for personal accounts. Google Docs can.
