<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/header-dark.png">
    <img src="images/header-light.png" height="80" alt="Smellalike">
  </picture>
</p>

<p align="center">Find perfumes that smell like the one you're viewing on Fragrantica, or one you search for.</p>

A browser extension for Chrome, Edge and Firefox. Lookups run on your computer, using a trimmed copy of the [Kaggle Fragrantica dataset](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes).

## Install

**Firefox:** [get Smellalike from Firefox Add-ons](https://addons.mozilla.org/addon/smellalike/).

**Google Chrome:** [get Smellalike from the Chrome Web Store](https://chromewebstore.google.com/detail/Smellalike/lafkjhnniicgmfhoddakfggbmgapgkhl).

### Manual install

[Download the project](https://github.com/migueldivo/Smellalike/archive/refs/heads/main.zip) and unzip it, then:

- **Chrome or Edge:** open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose **Load unpacked** and pick the `extension` folder.
- **Firefox (until you restart it):** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `extension/manifest.json`.

## Use

- Open a perfume on Fragrantica and click the Smellalike button, or click it anywhere and search by name.
- Results are ranked by whether people say two perfumes smell alike. Shared notes and accords fill the gaps when there are few votes.
- Use the arrows to compare two perfumes on Fragrantica, and the bookmark to save one.

## Privacy

There are no accounts, ads or tracking. Lookups and saved perfumes stay on your computer, and Fragrantica only opens when you click a link to it. See the [privacy policy](PRIVACY.md).

## Refresh the data

1. Download the latest dataset and replace `data/fragrantica/perfumes.jsonl`.
2. Run `node scripts/build-data.mjs`.
3. Run `node --test` and `node scripts/check-ranking.mjs`. When this was written, 76% of known dupes ranked in the top 10.
4. Reload the extension.

## Publish a new version

1. Raise `version` in `extension/manifest.json`. The stores reject a version they have already seen.
2. Run `npx web-ext build -s extension -a dist -o`.
3. Upload the zip from `dist` to the existing listing on [addons.mozilla.org](https://addons.mozilla.org/developers/) or the [Chrome Web Store](https://chrome.google.com/webstore/devconsole).

## Test

`node --test`

## License

[CC BY-NC-SA 4.0](LICENSE.md): credit the source, no commercial use, and share changes under the same license. The perfume data is adapted from [Fragrantica Perfumes](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes) by ledecanteur. This project is not affiliated with Fragrantica.
