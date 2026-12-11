# Dic Eng-To-Rus

---

## Web app

https://pc-aide.github.io/Dic-Eng-To-Rus/0-50/

<img src="https://i.imgur.com/quUwsC5.png">

---

## MP3 references

1. https://context.reverso.net/traduction/russe-francais/%D0%BC%D0%B0%D0%BC%D0%B0
2. https://en.openrussian.org/?search=%D0%B8%D0%BC%D1%8F

## QA with Playwright

Playwright QA is mandatory when adding or changing vocabulary. Add the matching image and MP3 files to `0-50/` whenever you add an entry to `0-50/dictionary.js`.

Run the tests in **headed mode** so the browser renders the GUI. A headless run is not sufficient to verify the image and audio behavior during **Next Word** transitions.

```sh
npm install
npx playwright install chromium
npx playwright test --headed
```

The tests verify that dictionary numbering is continuous and all image and MP3 files are available. They then step through every word and measure when the next image becomes visible and its audio starts. The image must appear within 1 second, and the image/audio start times must be within 500 ms of each other.

The tests also record image and MP3 **Waiting for server response** (TTFB) and total pending time. Both must remain **under 10,000 ms**. Image and MP3 requests are aborted after 8 seconds. Future-word MP3s are not fetched while the current word is displayed; delayed-response tests verify that stalled image and audio requests are canceled before the 10-second limit without blocking the exercise.
