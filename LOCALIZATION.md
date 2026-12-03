# Localization

Nuvylen bundles Simplified Chinese (`zh-Hans`), Traditional Chinese (`zh-Hant`),
English (`en`), Japanese (`ja`), Korean (`ko`), Spanish (`es`), Brazilian Portuguese
(`pt-BR`), French (`fr`) and German (`de`). Translations work offline.

## User behavior

- Settings → General → Language changes the interface immediately. Language names
  are shown in their own language so users can recover from an accidental choice.
- First-run terms and component setup also provide a language selector.
- The default follows the operating system's preferred language list. The first
  supported language wins; otherwise English is used. Chinese script preferences
  are respected, including Traditional Chinese for Taiwan, Hong Kong and Macao.
- Manual choice persists across restarts. Language preference is stored separately
  from download settings, history and the accepted terms version.
- Switching does not restart the app, recreate inputs, reset selection or restart
  transfers. The desktop app rechecks system language when focused.
- App controls, task states, settings, error guidance, usage declaration, tray and
  editable-field/task context menus share the same catalogs.
- Paths, filenames, URLs, credentials and downloaded content retain their original
  values. Original technical errors remain available for diagnosis. Unknown errors
  receive a localized category summary; server-supplied text is not translated.
- Windows-owned file picker chrome follows the Windows display language. App
  language selection cannot change Windows itself.

## Translation contributions

`shared/locales/*.json` are the maintained source of truth. Chinese source phrases
are stable message IDs. Add the same keys to every catalog, preserve all `{0}`,
`{1}`, etc. interpolation slots, and translate complete phrases rather than
concatenating fragments. Use native language names rather than country flags.

Use `t(key, values)` for interface text and `message` only for known app-owned
messages. Never apply message matching to filenames, paths or server content.
Store error/status identifiers in component state and translate while rendering,
so an existing message changes when the user switches language. Keep React keys
and internal task/action identifiers independent of translated labels.

Use `Intl`-based formatting helpers for dates and decimal numbers. Test long labels
at the supported 900 × 620 minimum desktop window as well as the standard size.
Do not load web fonts or remote translation services to display the interface.
Count phrases can define a `#one` variant. Pass the count as a number: `t` selects
the variant using `Intl.PluralRules` and formats numeric arguments for the current
locale. String values, including filenames and embedded braces, remain literal.

For a new locale, update `shared/i18n.mjs`, its type declarations, JSON catalogs,
Electron/NSIS locale lists in `package.json`, and NSIS language IDs in
`scripts/sync-installer-languages.mjs`. Then run `npm run i18n:installer` to refresh
the custom installer labels. The installer has its own language selection.

The translated usage declaration retains the existing source meaning and terms
version. A language change never silently records acceptance. Human review of
translation accuracy, particularly legal wording, remains welcome; translation
does not establish legal compliance in every country.

## Verification

`npm run build`, `npm test`, `npm run test:ui` and `npm run test:i18n`.

The localization tests check catalog/placeholder parity, static JSX coverage,
language persistence, all settings categories, terms and setup, retained input
identity/caret, selection, native editing roles and tray labels. Browser tests use
synthetic tasks; desktop tests use isolated profiles and never modify the user's
history. They do not certify native-speaker proofreading or test Windows-owned
dialog translations.
