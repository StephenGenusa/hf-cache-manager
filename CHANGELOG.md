# Changelog

## 1.4.2 — 2026-12-24

- **3-tier model tag classification and filtering:** cached models are now tagged offline across three orthogonal tiers
  using local files (`mmproj`, `config.json`, `model_index.json`, `modules.json`, `tokenizer_config.json`,
  `chat_template.jinja`, `preprocessor_config.json`, `README.md` front matter, and repo-name fallbacks):
  - **Capability:** Vision, Text / Chat, Embedding, Reranker, Image Gen, Video Gen, and Audio / Speech.
  - **Specialty:** Reasoning, Code, OCR / Doc, Omni, Computer Vision, 3D, and Tool calling.
  - **Format:** MLX, ONNX, EXL2/3, AWQ, GPTQ, FP8, NVFP4, and BnB alongside existing format kinds.
- **Sidebar filter UI and badges:** the library sidebar now groups active chips by Format, Capability, Specialty, and
  Status (hiding tiers and tags absent from your cache), adds a one-click **Clear** button, and displays color-coded
  tag badges on repo rows and in the repo detail header.
- **Larger default window and sidebar:** increased the default window size from `1100×760` to `1380×880` and widened
  the left sidebar from `270px` to `340px` so tiered filters, repo names, and badges have more room.

## 1.4.1 — 2026-12-21

- **Fix: download queue stalls when updating model cards or small files on large models.** Unchanged cached blobs larger
  than 16 MiB (e.g. multi-GB weights) are now verified by existence and expected Hub size when linking a new snapshot,
  while smaller unchanged files (<= 16 MiB) and all newly downloaded files remain fully content-hashed. Pause+Resume
  during a commit no longer queues a duplicate second pass once the first pass finishes, and already-present verified
  blobs now report their full byte count instead of `0 B`.
- **Fix: false "another program is downloading this" waits and drawer state.** Resuming this app's own `.incomplete`
  file no longer stalls for 10 minutes on permanent `huggingface_hub` `.locks/*.lock` files. Internal `app.lock` waits
  now display **Waiting** with the actual reason instead of blaming another program, and fresh queue snapshots no longer
  stay masked behind stale progress events after a state transition.
- **Fix: missing model cards & assets pull and update detection.** Pulling missing cards/assets now advances to `main`
  (linking unchanged cached weights) whenever no held non-asset files changed on `main` — preventing immediate false
  "out of date" badges — while falling back to the cached commit when weights or configs changed. Unlinked cached card
  blobs are now linked, pre-existing snapshot entries are skipped instead of failing with "a different file is already
  there", batch post-download rescans are coalesced, 0-byte Hub files download cleanly, LFS entries prefer `lfs.size`,
  and update checks ignore files that exist only in superseded snapshots.

## 1.4.0 — 2026-12-20

- **Missing model cards & assets:** repos whose current cached revision has no `README*` model card can now be found
  offline with the **No model card** filter chip in the library.
- **Bulk and per-repo pull with preview:** activating **No model card** shows a contextual **Pull cards & assets…** bar
  (and opening a repo without a model card shows **Pull model card & assets…** in the detail view). The preview dialog
  inspects each repo's currently cached commit on the Hub, lets you toggle between **Model cards and media assets** and
  **Model cards only (README)** with live file counts and sizes, checks free space, and queues missing files into the
  Downloads panel directly inside each repo's existing snapshot without moving `refs/main` or re-hashing cached weights.

## 1.3.0 — 2026-12-20

- **Fix: draft and MTP model identification.** Separate MTP and speculative-decoding drafter GGUFs (case-insensitive
  `mtp/`/`draft/`/`drafter/`/`DFlash/`/`DSpark/`/`EAGLE/` folders, `*-MTP-*.gguf` files alongside main quants, and
  `*-draft-*`/`*-DFlash-*`/`*-DSpark-*`/`*-EAGLE*` filenames) are now classified as draft files instead of main model
  quants, while repos with embedded MTP layers keep their main quants. Much smaller auxiliary GGUFs (under half the
  main model's parameter count) can no longer beat the actual model as the recommended green pick, and **Select the
  best pick** never picks draft files or enables when no main model quant fits.
- **Fix: screen flicker with the Downloads panel open.** Isolated the Downloads drawer, its scroll list (with a stable
  scrollbar gutter), and the main pane onto dedicated layout/paint layers, moved live download speed/ETA onto a
  height-stable tabular row, and stopped Download mode from re-rendering at 4 Hz on byte/speed progress ticks.

## 1.2.1 — 2026-12-06

- **Orphaned blobs:** unlinked 64-hex (LFS) and 40-hex (git-sha1) blobs in a repo's `blobs/` folder are now detected
  and surfaced as an **orphaned** badge in the library list, an **Orphaned blobs** filter chip, and a selectable
  **orphaned blobs (unlinked)** group inside the repo detail view. Orphaned blobs can be cleaned up safely through
  Recently Deleted or permanent deletion (with shared-store, view-impact, and incomplete-download checks).
- **Window title:** shows the current app version (e.g. `HF Cache Manager v1.2.1`).

## 1.2.0 — 2026-11-20

- **Check for updates:** one click compares every cached repo with its `main` revision on the Hub and gives an
  **update** badge to each repo where the Hub has a newer version of a file you already have. The **Updates** chip
  keeps only those repos. The findings are saved, survive a restart, and clear once the files are refreshed. Opening a
  badged repo checks it again and marks the groups and files with a newer version. The check uses your token for gated
  and private repos, waits as long as the Hub asks when it rate-limits, and can be cancelled.
- **Repo menu:** right-click a repo in the library, a looked-up repo or a recent look-up for **Open on Hugging Face**;
  library repos also have **Open in Download tab**. Clicking a repo's name opens its Hugging Face page.
- **Select All** ticks every group of the open repo. Locked components stay out until they are unlocked.
- **Downloads:** when a new revision reuses files already in the cache, they are checked against their hash before
  they are linked, and the file's line shows how much has been checked, so a long check no longer looks stuck.
- **Fix: clearer error for a mismatched cached file.** When the cache already holds a file under the Hub's name with
  other content, the download now says so and how to clear it (delete it from the library, then download again),
  instead of "a different file is already there".

## 1.1.0 — 2026-11-19

- **Export to drive:** copy models from the library to a USB drive. The app shows the connected drives, checks that
  the selection fits, and writes only inside a folder named `hf-cache-manager-transfer`. It never deletes or replaces
  a file on the drive. Large files are stored in parts of 1 GB, so the drive can use FAT32, exFAT, NTFS or ext4.
- **Load from USB:** in Download mode, list the models on a connected drive and load them into the cache. Each file is
  checked against its Hugging Face hash before it enters the cache. Nothing in the cache or in the saved settings
  points to the drive. Loading never goes online, so it works with `HF_HUB_OFFLINE=1`.
- **Configuration:** `HFCM_TRANSFER_ROOTS` names the folders to use as drives when a drive is mounted in an unusual
  place.
- **Fix: Windows caches with the shared blob store.** The store marker and `.refs` files that `huggingface_hub` writes
  with CRLF line endings on Windows are now read correctly. A file that is not LFS, linked to a blob named by its
  40-hex git id, now counts that blob's size instead of 0.

## 1.0.1 — 2026-11-10

- **Diffusion and ComfyUI repos:** a new kind, "Diffusion / ComfyUI", for repos whose model card or configs say they
  are a diffusion model or packaged for ComfyUI, with advice worded to match.
- **Name hints:** `W#A#`, `MXFP#`, `INT#` and `LoRA` in file names are explained.
- **Fix:** a download look-up no longer expires while you are still choosing files. When a look-up again is needed,
  the footer says why (the look-up expired, the cache changed, or the repo changed on the Hub) instead of always
  saying the repo changed.

## 1.0.0 — 2026-10-31

First release.

- **Library:** every cached model, dataset and space by name, size and kind, with LM Studio and Ollama usage; search,
  sort and filters; a header meter of the cache against the whole disk.
- **Contents in human terms:** GGUF quants, vision projectors and draft models, pipeline components and sharded
  weights as groups; hover hints for every part of a model file name.
- **Keep advice:** green, yellow or red verdicts per quant from the GGUF header's model shape against your GPU, RAM,
  context length, KV-cache type and tools; one judgment for each non-GGUF repo. Detected hardware can be adjusted in
  Settings.
- **Safe deletion:** a review of every file removed and kept, the space actually freed, and the LM Studio and Ollama
  links affected; the cache is re-checked when you confirm.
- **Recently Deleted:** restorable deletions on the same disk, emptied automatically after 14 days (configurable);
  permanent deletion with a typed confirmation.
- **Download mode:** look up a repo id or Hugging Face URL, see what each file requires on disk with advice for this
  PC, and download into the cache exactly as `hf download` would: resumable, verified against the Hub's SHA-256, with a
  free-space check and a downloads panel.
- **Sync:** rebuild the LM Studio and Ollama symlink views with a preview first, compatible with the `hf-xfer` CLI from
  [hf-hub-utilities](https://github.com/StephenGenusa/hf-hub-utilities).
- **Packages:** Linux AppImage, Windows installer and macOS zip (x64).

See [Known limitations](README.md#known-limitations).
