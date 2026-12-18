# Practice

[한국어](README-kr.md)

Create your own quiz library, practice one question at a time or in scroll view, and retry missed or flagged questions. The header’s **English / 한국어** dropdown changes the interface, not your question or note text. Your browser remembers the selection.

<img src="docs/images/practice-example-en.png" alt="Practice screen with a sample answer selected" width="600">

Dark-mode preview with a sample question in English.

## Get started

1. Choose **Use this template** on GitHub, then clone your copy.
2. Run `node full/server.mjs` and open `http://127.0.0.1:18318`. The library starts empty. No dependencies need to be installed.
3. Copy [`examples/basic/set.json`](examples/basic/set.json) to `sets/my-first-set/set.json`. Edit it and restart the server. The app never loads `examples/` automatically.

## Write a question set

Each folder under `sets/` contains one `set.json`. Use `area` for an entry on the area picker, `topic` for a group within that area, and `title` to name the set. The picker appears when at least one set has an `area`; sets without one appear under **General**. Keep set and question IDs stable when renaming folders or labels; use a new ID if an edit changes what a saved answer means. Prompts, choices, and explanations are plain text. Each topic shows one list of sets; no type is required. `answer` is the one-based choice number, or `null` for an ungraded self-check (`choices` can be empty). Add `acceptedAnswers` to accept several choices, including the primary `answer`.

## Keep personal data out of Git

`sets/`, `data/`, `notes/`, `media/`, and local `.env` files are ignored. Only the empty `sets/` placeholder is tracked. Put private questions, answer keys, progress, notes, and audio in these paths or outside the repository. Keep reusable format changes in `examples/` and the source. `.gitignore` does not remove files already tracked by Git.

## Optional private hosting

Without sync configuration, answers stay in the current browser. For sync and study notes, bind the app to loopback behind private Tailscale Serve, never Funnel. Set `PRACTICE_SYNC_OWNER` to the permitted Tailscale login, `PRACTICE_SYNC_ORIGIN` to the exact HTTPS origin including any port, and `PRACTICE_SYNC_FILE` and `PRACTICE_NOTEBOOK_FILE` to private absolute paths in an existing directory. Do not expose the loopback backend directly: it trusts the identity header supplied by Serve. The catalog is available to clients allowed to reach the app.

Optional listening tracks use `topic`, `title`, `seconds`, `file`, and `loop` in `full/public/narration.mjs`. Point `PRACTICE_NARRATION_DIR` at the directory containing the audio; playback uses the same owner check.

## Add questions from the library

Behind private Serve, set `PRACTICE_SYNC_OWNER` and `PRACTICE_SYNC_ORIGIN` as above. Set `PRACTICE_IMPORT_FILE` to a separate absolute path in an existing private writable directory. One server process manages this file (mode `0600`, 32 MiB maximum). Imported questions are visible to everyone who can read the catalog; only the owner can add them.

To define destinations before the first upload, point `PRACTICE_IMPORT_CONFIG` at a private JSON file such as `{"areas":["Math","Science"],"aliases":{"Physics":"Science"}}`. Restart after changing configuration. Exact area names in the library or configuration take precedence over aliases. Alias targets must already exist.

Choose **+ Add questions** and select one question set JSON or a ZIP with `set.json` at the root or in subfolders. The library keeps each topic and ID. Choose a destination once per unknown area, or leave it on **Skip**. Sets without an area go to **General** when no named areas exist; otherwise choose their destination together.

Check the counts and choose **Register** within ten minutes. Only the two most recent pending uploads are kept in memory. Registration skips duplicate IDs, invalid sets and unresolved groups, updates the catalog and sync immediately, and leaves saved answers alone. Progress backups are not question sets.

Use UTF-8 JSON up to 2 MiB per set. ZIP imports and the ZIP tests require `python3` on `PATH` (standard library only). Stored or deflated ZIPs are limited to 4 MiB, 128 entries and 8 MiB uncompressed. The server reads matching members in memory without extracting files.

Run `node --test` to verify the app. This template contains application code and synthetic fixtures, not an existing user's content or deployment configuration.
