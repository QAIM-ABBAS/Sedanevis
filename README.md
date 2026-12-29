# صدانویس (Sadanevis)

Offline speech-to-text for Android (Persian and 70+ other languages, downloaded in the app). Pick an audio/video file (or share a Telegram voice note to the app), or
record directly (e.g. a class), and it is transcribed on the device with [tinyasr](https://github.com/dkaraush/tinyasr)
(Telegram's TinyASR) and the language packs the user downloads. Nothing leaves the phone: the only network use is the
one-time download of language packs and of the optional on-device AI model (INTERNET permission).

## New in 3.1
- **Language packs, nothing bundled**: the APK no longer ships `fa.tzf` (~36 MB smaller). A new screen
  («زبان‌های تبدیل صدا», from the language chip on the home card) lists the 38 tinyasr model files of
  `TelegramMessenger/TinyASR` (`models/<id>.tzf.gz`, 30–40 MB each, 70+ languages incl. Persian, English, Urdu, Arabic and
  dialects, Turkish, Hindi, Russian, French, German, Chinese…). Download (resumable, pause/resume, 6 retries, free-space
  check, SHA-256 of the .gz, gunzip + TZF header check), delete, and choose the transcription language (exact model codes,
  e.g. `ku-Sorani`, `zh-Hant`, `ar-EG`). One language per file, as tinyasr requires. Picking a file or recording with no
  language installed opens the screen. Upgrades keep the old unpacked `files/models/fa.tzf` as the installed «fa» pack.
- `AsrManager.java` (catalog, download, selection); `MainActivity` loads the chosen pack and reloads when it changes;
  `langui.js` (screen + home chip); transcript text uses `dir="auto"` so LTR languages read correctly.
- Only Silero VAD and tinypar stay bundled. The download source is the AI section's mirror setting.

## New in 3.0
- **On-device AI (LLM)**: llama.cpp (tag `b13795`) + a small JNI bridge (`native-llm/`), Qwen3 GGUF models downloaded
  once inside the app, then fully offline. Used for: AI summary (short / medium / bullets / study notes, chunked
  map-reduce for long transcripts), AI mind map (strict JSON constrained by a GBNF grammar, validated + repaired, one
  retry, extractive fallback; from the full text or from the summary – «نموداری کردن چکیده»), AI Q&A over BM25
  passages with cited passages (jump to text / play), text actions on the transcript or a selection (fix punctuation,
  spoken → formal Persian, title, key points & terms, quiz, flashcards, English translation; replace / insert / copy,
  undo + «متن اصلی»), optional auto title after transcription, and a chat tab (گفتگو) with streaming, Markdown, copy,
  regenerate, stop, saved conversations (SQLite) and archive file/folder attachments (retrieval when too long).
  Every AI view keeps the no-AI version next to it («بدون هوش مصنوعی») and is labelled.
- **New theme**: minimal/classic, built on the powder blue #C0D5E8 (tint) and a deep navy of the same hue (#2F4B66) for
  actions and text accents (WCAG AA); warm off-white background, white cards with 1px borders, 12–16 px radii;
  dark mode #121A22 with #C0D5E8 accents; muted mind-map palette; new launcher/adaptive icon; PDF/DOCX accent #2F4B66.

### AI models (Model manager: header ✨ → «هوش مصنوعی»)
| | file (Hugging Face) | size | SHA-256 |
|---|---|---|---|
| «سبک» (default) | `unsloth/Qwen3-1.7B-GGUF` / `Qwen3-1.7B-Q4_K_M.gguf` | 1,107,409,472 B | `b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897` |
| «دقیق» (≥8 GB RAM) | `unsloth/Qwen3-4B-Instruct-2507-GGUF` / `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` | 2,497,281,120 B | `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597` |

URL = `<mirror>/<repo>/resolve/main/<file>`, mirror = `https://huggingface.co` (default), `https://hf-mirror.com`, or a
custom base / full `.gguf` URL. Qwen3-1.7B has no 2507 Instruct variant, so it runs in non-thinking mode (empty
`<think></think>` prefill, the same as the official template with `enable_thinking=false`); any `<think>` block is
stripped. Download: own resumable HTTP client (Range requests, manual redirects, pause/resume, 6 retries with backoff,
free-space check, SHA-256 + GGUF header check, wake/wifi lock, screen kept on while downloading). Import of any `.gguf`
from phone storage (ChatML or the model's own chat template via `llama_chat_apply_template`). Delete / switch, RAM and
speed info, test button «سلام، خودت رو معرفی کن» with tokens/s.

### Engine (`native-llm/`)
- `llm_core.{h,cpp}` – load (mmap, GGUF header check first, q8_0 KV cache with flash attention, f16 fallback), context
  4096 (8192 on ≥7 GB RAM phones), 2–4 threads, batch 512, **KV-cache prefix reuse** across calls (prompts put the
  transcript first so consecutive summary/map/actions on one file re-use it), streaming of complete UTF-8 pieces,
  cancel (also during prompt processing via the abort callback), optional GBNF grammar (fast path: check only the
  sampled token), top-k → penalties → top-p → temp sampling.
- `llm_jni.cpp` – `ir.sadanevis.app.Llm` natives (UTF-8 byte arrays both ways).
- `build-llm.sh` – CMake + the NDK toolchain: arm64-v8a, API 24, c++_shared, `GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS`
  → `libggml-cpu-android_armv8.0_1 … armv9.2_2.so`; ggml picks the best variant at runtime (dotprod / fp16 / i8mm /
  SVE / SME), so older arm64 phones use the armv8.0 build. 16 KB page aligned. AI is disabled (with a message) on
  32-bit / x86 devices or when the library can't load; a model below its RAM class is refused with a hint.
- Java: `Llm.java` (JNI), `LlmManager.java` (catalog, download, import, load/unload, idle unload after N minutes and
  30 s after going to the background, `onTrimMemory`, generation on one background thread, events to the page).
  No foreground service and no new permission besides INTERNET.
- Web: `ai.js` (prompts, map-reduce, JSON grammar/repair, grounded Q&A, actions, chat context, Markdown) and
  `aiui.js` (settings, AI panes, text actions, title suggestion, chat).



## Features (2.0, all kept)
- Transcribe files (picker, share sheet, "Open with", several at once → queue) and in-app recordings (ضبط مستقیم):
  MediaRecorder AAC/M4A in a microphone foreground service (keeps recording with the screen off; notification with
  pause/stop), timer + level meter. A recording is never lost: if transcription fails it is saved with its audio.
- Archive (آرشیو) with normalized Persian full-text search (ي/ی, ك/ک, ZWNJ, diacritics, Arabic/Persian digits),
  sort by date/name, filter by folder. Folders (پوشه‌ها) with colour + emoji, a notes space and plain text notes.
- Trash (سطل زباله): restore / delete forever; purged after 30 days (on app start + a daily JobScheduler job).
- Item screen: متن · چکیده · نمودار · سوال, audio player (play/pause, seek, 1×/1.5×/2×) synced with TinyASR word
  timestamps (tap a sentence to play from there; the current sentence is highlighted, also after edits — word-level
  alignment), editor with autosave, undo/redo and "restore original transcript".
- No-AI text tools (`app/assets/web/nlp.js`): Persian normalization, stopwords, light stemming; extractive summary
  (TextRank + centroid + keyword coverage, MMR de-duplication; short / medium / bullets; only original sentences, in
  order, each linked to its place); keywords (TF-IDF over sentences + bigrams); mind map (root = title or the main
  keyword, branches = tinypar paragraphs or TextTiling sections labelled by section TF-IDF keywords, leaves = key
  sentences) rendered as an interactive RTL SVG (`mindmap.js`: pan/zoom/pinch, collapse, tap → jump to text, PNG);
  question → BM25 passage ranking with prefix-matching and phrase bonus, shown as highlighted passages of the text.
- Export: PDF (the WebView's own print output written to a file; Android print dialog as fallback), Word .docx
  (`DocxWriter`: OOXML with w:bidi/w:rtl, Vazirmatn embedded as obfuscated fonts), .txt, mind-map PNG; optional
  summary + diagram; saved via ACTION_CREATE_DOCUMENT or shared (`ShareProvider`).
- Storage: SQLite (`Db.java`, `files/` for audio copies and word timestamps); v1 history (WebView localStorage) is
  migrated on first launch.

License: GPL-3.0-or-later (same as tinyasr and its models). Vazirmatn font: SIL OFL 1.1 (`app/assets/web/OFL.txt`).
Silero VAD: MIT.

## Layout
- `native/` – Rust cdylib `libsadanevis_jni.so`: a dependency-free JNI bridge over tinyasr's C API
  (`Java_ir_sadanevis_app_Asr_*`). Depends on `../tinyasr` (upstream source, unmodified).
- `tinyasr/` – upstream tinyasr source (src/, include/, Cargo.toml, LICENSE, README) at the time of the build.
- `app/` – the Android module (Gradle, existing flat layout): `build.gradle`, `AndroidManifest.xml`, `res/`, `java/`
  (MainActivity = WebView UI bridge + share/open intents + transcription queue + player + export; AudioDecoder =
  MediaExtractor/MediaCodec decoding to 16 kHz mono; Asr = JNI; Db = SQLite; RecordService = recording FGS;
  PurgeJob = daily trash purge; DocxWriter; ShareProvider; `android/print/PdfPrint` = print-to-file helper),
  `assets/web/` (the UI: index.html, app.css, app.js, nlp.js, mindmap.js, ai.js, aiui.js, langui.js, Vazirmatn.woff2), `assets/fonts/`
  (static Vazirmatn Regular/Bold TTF instanced from the variable font, for DOCX embedding and PDF), `assets/models/` (silero_vad.onnx.gz, tinypar.tpar.gz from
  tinyasr/models; AGP stores them un-gzipped+deflated, unpacked to files/ on first run), `jniLibs/` (output of
  `build-native.sh`; the 1.0.1 libs are included so Gradle alone can rebuild the APK).
- `build-native.sh` – builds the JNI lib for arm64-v8a, armeabi-v7a, x86_64, x86 with the official NDK clang at API 24
  (like cargo-ndk): 16 KiB-aligned segments, DT_SONAME, GNU+SysV hash, no packed/RELR relocations.
- `build.sh` – `build-native.sh` + `./gradlew assembleRelease` (Gradle 8.9 wrapper, AGP 8.7.3).
- `native-llm/`, `build-llm.sh` – the on-device LLM (see «Engine» above). `app/jniLibs/arm64-v8a/` also holds
  `libllama.so`, `libggml*.so`, `libsadanevis_llm.so`, `libc++_shared.so`.

## App config (app/build.gradle)
applicationId `ir.sadanevis.app`, versionCode 6 / versionName 3.1, minSdk 24, targetSdk/compileSdk 35,
ABIs arm64-v8a armeabi-v7a x86_64 x86, native libs compressed + extracted at install (`useLegacyPackaging true`,
manifest gets `extractNativeLibs="true"`), release signed with v1+v2+v3 using `../sadanevis.jks`
(alias/passwords `sadanevis`; override with `-Psadanevis.keystore=… -Psadanevis.storePassword=…`).
Android 15 edge-to-edge enforcement is opted out (`res/values*-v35/themes.xml`) so the UI looks as in 1.0.

## Build
1. JDK 17; Android SDK with `platforms;android-35` and `build-tools;35.0.0` (`local.properties`: `sdk.dir=…`);
   Android NDK r27+ (`ANDROID_NDK_HOME`); Rust stable +
   `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android`.
2. `./build.sh` → `app/build/outputs/apk/release/app-release.apk` (`./build-llm.sh` first when native-llm/ or the
   llama.cpp tag changes; its output is committed in `app/jniLibs/arm64-v8a/`).
   On ARM64 Linux hosts additionally: `apt install qemu-user-static lld libc6:amd64 libstdc++6:amd64 zlib1g:amd64`
   (the NDK clang and aapt2 are x86_64 binaries; `build-native.sh` and `build.sh` handle the rest).
   **Building on ARM64 Linux (build-llm.sh)**: `apt install clang-19 lld-19 llvm-19 cmake ninja-build`; extract only
   `build/`, `meta/`, `source.properties`, `toolchains/llvm/prebuilt/linux-x86_64/{sysroot,lib/clang/18/lib/linux}` of
   NDK r27d and put wrappers in `toolchains/llvm/prebuilt/linux-x86_64/bin/`: `clang`/`clang++` →
   `exec clang-19 -resource-dir=RES --ld-path=/usr/bin/ld.lld-19 --rtlib=compiler-rt --unwindlib=libunwind "$@"`
   (RES = dir with `include` → clang-19's headers and `lib/linux` → the NDK's runtime libs) and `llvm-ar`, `llvm-strip`,
   `ld.lld` … → the llvm-19 tools. The legacy NDK toolchain file is used (`-DANDROID_USE_LEGACY_TOOLCHAIN_FILE=ON`).
