# Third-party notices

Spirit Telegraph is released under the MIT license (see `LICENSE`). This file credits third-party
data and software that the app bundles or uses. Each section is added by the part of the app that
introduces the dependency.

## Predictions

### Word list

**No third-party word data is bundled.** The offline predictor's word list
(`src/predict/lexicon-data.ts`) was written by hand for this project: about 1,100 everyday English
words in frequency bands, plus a set of augmentative and alternative communication (AAC) core
words. The bands are our own judgement, not copied or derived from any published frequency list or
corpus. It is part of this repository and covered by its MIT license.

### Libraries

| Package             | Used for                                          | License    |
| ------------------- | ------------------------------------------------- | ---------- |
| `idb-keyval`        | Storing learned words in the browser's IndexedDB  | Apache-2.0 |
| `zod`               | Validating stored history and API requests/replies | MIT        |

The full license texts ship with each package in `node_modules/<package>/`.

### AI service

Optional AI suggestions come from [Groq](https://groq.com)'s hosted API. `api/predict.ts` calls it
server-side with plain `fetch`, so no Groq code is bundled or shipped to the browser.
