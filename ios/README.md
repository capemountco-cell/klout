# Klout for iPhone

SwiftUI, iOS 17+. The Xcode project is generated from `project.yml` with
[XcodeGen](https://github.com/yonaskolb/XcodeGen) and isn't checked in.

- `Klout/Core`: figures, formatting and data types, with no UI. Covered by `KloutTests`.
- `Klout/App`: sign-in, Supabase access, app state, background ranking alerts.
- `Klout/Views`: the screens.

`.github/workflows/ios.yml` builds and tests every push and uploads an unsigned
`Klout.ipa` for sideloading. Add `[live]` to a commit message to also run the
end-to-end test against the real backend, with screenshots.

The backend is `supabase/fillsign`. No secret keys ship in the app: the Serper
key is the `KLOUT_SERPER_API_KEY` Edge Function secret in Supabase.
