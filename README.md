<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/header-dark.png">
    <img src="images/header-light.png" height="80" alt="Smellalike">
  </picture>
</p>

<p align="center">Find perfumes that smell like the one you're viewing on Fragrantica, or one you search for.</p>

A browser extension for Chrome, Edge and Firefox. Lookups run on your computer, using a trimmed copy of the [Kaggle Fragrantica dataset](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes).

## Install

- **Chrome or Edge:** open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose **Load unpacked** and pick the `extension` folder.
- **Firefox (until you restart it):** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `extension/manifest.json`.
- **Firefox (permanent):** run `npx web-ext build -s extension -a dist -o`, then submit the zip from `dist` at https://addons.mozilla.org/developers/ with **On your own** distribution. Mozilla returns a signed file to install.

## Refresh the data

1. Download the latest dataset and replace `data/fragrantica/perfumes.jsonl`.
2. Run `node scripts/build-data.mjs`.
3. Run `node --test` and `node scripts/check-ranking.mjs`. When this was written, 76% of known dupes ranked in the top 10.
4. Reload the extension.
5. For the signed Firefox version, raise `version` in `extension/manifest.json`, then build and submit a new zip as described under Install. Mozilla rejects a version it has already seen.

## Test

`node --test`

## Data license

`extension/perfumes.gz` is adapted from [Fragrantica Perfumes](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes) by ledecanteur. Fields were removed, and different spellings of the same note were merged and grouped into families. The original and this adapted file are licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): credit the source, no commercial use, and share changes under the same license. This project is not affiliated with Fragrantica.
