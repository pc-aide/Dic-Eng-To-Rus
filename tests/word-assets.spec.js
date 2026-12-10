const { test, expect } = require('@playwright/test');

test('all dictionary image and audio files are available', async ({ page, request }) => {
    await page.goto('/0-50/');

    const words = await page.evaluate(() => Object.entries(dictionary)
        .map(([number, word]) => ({ number: Number(number), ...word })));
    expect(words.map(({ number }) => number)).toEqual(
        Array.from({ length: words.length }, (_, index) => index + 1)
    );

    for (const asset of words.flatMap(({ image, mp3 }) => [image, mp3])) {
        const response = await request.get(new URL(`/0-50/${asset}`, page.url()).href);
        expect(response.ok(), `${asset} should be available`).toBeTruthy();
    }
});

test('each next word displays its image and starts its pronunciation without a loading gap', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/0-50/');
    await page.evaluate(() => {
        window.__mediaEvents = {};
        const originalNextWord = nextWord;
        window.nextWord = (...args) => {
            window.__mediaEvents.advanceStartedAt = performance.now();
            return originalNextWord(...args);
        };
    });

    const totalWords = await page.evaluate(() => wordCount);
    for (let wordNumber = 1; wordNumber < totalWords; wordNumber++) {
        const { answer, nextAudio } = await page.evaluate(() => ({
            answer: dictionary[currentWordNumber].russian,
            nextAudio: dictionary[currentWordNumber + 1].mp3
        }));

        await page.evaluate(audioPath => {
            window.__mediaEvents = {};
            document.getElementById('wordImage').addEventListener('load', () => {
                window.__mediaEvents.imageLoadedAt = performance.now();
            }, { once: true });
            preloadedAudio.get(audioPath).addEventListener('playing', () => {
                window.__mediaEvents.audioPlayingAt = performance.now();
            }, { once: true });
        }, nextAudio);

        await page.locator('#russianInput').fill(answer);
        await page.getByRole('button', { name: 'Submit' }).click();
        await page.waitForFunction(() => {
            const word = dictionary[currentWordNumber];
            const image = document.getElementById('wordImage');
            const audio = preloadedAudio.get(word.mp3);
            return image.alt === word.english && image.complete && image.naturalWidth > 0
                && !audio.paused && audio.currentTime > 0
                && window.__mediaEvents.imageLoadedAt !== undefined
                && window.__mediaEvents.audioPlayingAt !== undefined;
        });

        const timings = await page.evaluate(() => window.__mediaEvents);
        expect(timings.imageLoadedAt - timings.advanceStartedAt).toBeLessThan(1000);
        expect(Math.abs(timings.imageLoadedAt - timings.audioPlayingAt)).toBeLessThan(500);
    }
});
