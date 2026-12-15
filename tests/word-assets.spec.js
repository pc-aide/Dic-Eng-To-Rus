const { test, expect } = require('@playwright/test');

test('all dictionary image and audio files are available', async ({ page, request }) => {
    await page.goto('/0-50/');

    const words = await page.evaluate(() => Object.entries(dictionary)
        .map(([number, word]) => ({ number: Number(number), ...word })));
    expect(words.map(({ number }) => number)).toEqual(
        Array.from({ length: words.length }, (_, index) => index + 1)
    );

    for (const asset of words.flatMap(({ image, mp3 }) => [image, mp3])) {
        const response = await request.get(
            new URL(`/0-50/${asset}`, page.url()).href,
            { timeout: 8000 }
        );
        expect(response.ok(), `${asset} should be available`).toBeTruthy();
    }
});

test('a failed audio preload is retried when the image is clicked', async ({ page }) => {
    let childAudioRequestCount = 0;
    await page.route('**/child.mp3', async route => {
        childAudioRequestCount++;
        if (childAudioRequestCount === 1) {
            await route.fulfill({ status: 503 });
            return;
        }
        await route.continue();
    });

    await page.goto('/0-50/');
    await page.evaluate(() => {
        currentWordNumber = 16;
        displayCurrentWord();
    });
    await expect(page.locator('#wordImage')).toHaveAttribute('alt', 'child');
    await page.waitForFunction(() => !preloadedAudioRequests.has('child.mp3'));

    await page.getByRole('button', { name: 'Play pronunciation' }).click();
    await page.waitForFunction(() => {
        const audio = preloadedAudio.get('child.mp3');
        return audio && !audio.paused;
    });
    expect(childAudioRequestCount).toBe(2);
});

test('each next word displays its image and starts its pronunciation without a loading gap', async ({ page }) => {
    test.setTimeout(60_000);
    await page.route('**/boy.png', async route => {
        await new Promise(resolve => setTimeout(resolve, 2000));
        await route.continue();
    });
    const mediaRequestTimings = [];
    const mediaRequestStartedAt = new Map();
    const getAssetName = request => new URL(request.url()).pathname.split('/').pop();
    page.on('requestfinished', request => {
        const asset = getAssetName(request);
        if (!/\.(png|jpe?g|mp3)$/i.test(asset)) return;

        const startedAt = mediaRequestStartedAt.get(request);
        mediaRequestStartedAt.delete(request);
        const responseStart = request.timing().responseStart;
        mediaRequestTimings.push({
            asset,
            waitingForServerMs: responseStart >= 0 ? Math.round(responseStart) : null,
            pendingMs: startedAt === undefined ? null : Date.now() - startedAt,
            outcome: 'completed'
        });
    });
    page.on('request', request => {
        if (/\.(png|jpe?g|mp3)$/i.test(getAssetName(request))) {
            mediaRequestStartedAt.set(request, Date.now());
        }
    });
    page.on('requestfailed', request => {
        const startedAt = mediaRequestStartedAt.get(request);
        if (startedAt === undefined) return;
        mediaRequestStartedAt.delete(request);
        mediaRequestTimings.push({
            asset: getAssetName(request),
            waitingForServerMs: null,
            pendingMs: Date.now() - startedAt,
            outcome: request.failure() || 'failed'
        });
    });
    await page.goto('/0-50/');
    await page.evaluate(() => {
        window.__mediaEvents = {};
        const originalNextWord = nextWord;
        window.nextWord = (...args) => {
            window.__mediaEvents.advanceStartedAt = performance.now();
            const result = originalNextWord(...args);
            const audio = preloadedAudio.get(dictionary[currentWordNumber].mp3);
            audio.addEventListener('playing', () => {
                window.__mediaEvents.audioPlayingAt = performance.now();
            }, { once: true });
            return result;
        };
        const image = document.getElementById('wordImage');
        new MutationObserver(() => {
            if (image.alt === window.__expectedImage
                && image.style.visibility === 'visible'
                && window.__mediaEvents.imageVisibleAt === undefined) {
                window.__mediaEvents.imageVisibleAt = performance.now();
            }
        }).observe(image, { attributes: true, attributeFilter: ['alt', 'style'] });
    });

    const totalWords = await page.evaluate(() => wordCount);
    const transitionTimings = [];
    for (let wordNumber = 1; wordNumber < totalWords; wordNumber++) {
        const { answer, nextEnglish } = await page.evaluate(() => ({
            answer: dictionary[currentWordNumber].russian,
            nextEnglish: dictionary[currentWordNumber + 1].english
        }));

        await page.evaluate(english => {
            window.__mediaEvents = {};
            window.__expectedImage = english;
            document.getElementById('wordImage').addEventListener('load', () => {
                window.__mediaEvents.imageLoadedAt = performance.now();
            }, { once: true });
        }, nextEnglish);

        await page.locator('#russianInput').fill(answer);
        await page.getByRole('button', { name: 'Submit' }).click();
        await page.waitForFunction(() => {
            const word = dictionary[currentWordNumber];
            const image = document.getElementById('wordImage');
            const audio = preloadedAudio.get(word.mp3);
            return image.alt === word.english && image.currentSrc.startsWith('blob:')
                && image.complete && image.naturalWidth > 0
                && image.style.visibility === 'visible'
                && !audio.paused && audio.currentTime > 0
                && window.__mediaEvents.imageLoadedAt !== undefined
                && window.__mediaEvents.imageVisibleAt !== undefined
                && window.__mediaEvents.audioPlayingAt !== undefined;
        }, null, { timeout: 5000 });

        const timings = await page.evaluate(() => window.__mediaEvents);
        const imageVisibleDelay = timings.imageVisibleAt - timings.advanceStartedAt;
        const imageAudioGap = Math.abs(timings.imageVisibleAt - timings.audioPlayingAt);
        expect(imageVisibleDelay).toBeLessThan(1000);
        expect(imageAudioGap).toBeLessThan(500);
        transitionTimings.push({
            word: nextEnglish,
            imageVisibleMs: Math.round(imageVisibleDelay),
            audioPlayingMs: Math.round(timings.audioPlayingAt - timings.advanceStartedAt),
            imageAudioGapMs: Math.round(imageAudioGap)
        });
    }

    console.log('Next-word media timings (ms):', JSON.stringify(transitionTimings));
    console.log('Media request waits and pending times (ms):', JSON.stringify(mediaRequestTimings));
    const serverWaits = mediaRequestTimings
        .map(({ waitingForServerMs }) => waitingForServerMs)
        .filter(wait => wait !== null);
    const pendingTimes = mediaRequestTimings
        .map(({ pendingMs }) => pendingMs)
        .filter(pending => pending !== null);
    expect(serverWaits.length).toBeGreaterThan(0);
    expect(Math.max(...serverWaits)).toBeLessThan(10_000);
    expect(Math.max(...pendingTimes)).toBeLessThan(10_000);
});

test('a slow shy image request eventually displays the image', async ({ page }) => {
    test.setTimeout(20_000);
    await page.route('**/shy.png', async route => {
        await new Promise(resolve => setTimeout(resolve, 9000));
        await route.continue();
    });
    await page.goto('/0-50/');
    let shyRequestStartedAt;
    page.on('request', request => {
        if (request.url().endsWith('/shy.png')) shyRequestStartedAt = Date.now();
    });
    const shyRequestFinished = page.waitForEvent(
        'requestfinished',
        request => request.url().endsWith('/shy.png')
    );
    await page.evaluate(() => {
        currentWordNumber = 24;
        window.__nextWordStartedAt = performance.now();
        nextWord();
    });

    await expect(page.locator('#imageLoadingFallback'))
        .toHaveText('Image is still loading...', { timeout: 3000 });
    const { fallbackDelay, audioPlaying } = await page.evaluate(() => ({
        fallbackDelay: performance.now() - window.__nextWordStartedAt,
        audioPlaying: !preloadedAudio.get(dictionary[currentWordNumber].mp3).paused
    }));
    expect(fallbackDelay).toBeLessThan(3000);
    expect(audioPlaying).toBeTruthy();

    await shyRequestFinished;
    const pendingMs = Date.now() - shyRequestStartedAt;
    await page.waitForFunction(() => {
        const image = document.getElementById('wordImage');
        return image.alt === 'shy' && image.complete && image.naturalWidth > 0
            && image.style.visibility === 'visible'
            && document.getElementById('imageLoadingFallback').hidden;
    });
    expect(pendingMs).toBeGreaterThanOrEqual(8000);
    console.log('Slow shy.png request completed after (ms):', pendingMs);
});

test('the next word MP3 is not fetched early and plays after a slow response', async ({ page }) => {
    test.setTimeout(20_000);
    await page.route('**/child.mp3', async route => {
        await new Promise(resolve => setTimeout(resolve, 9000));
        await route.continue();
    });

    let childAudioRequestCount = 0;
    let childAudioRequestStartedAt;
    page.on('request', request => {
        if (request.url().endsWith('/child.mp3')) {
            childAudioRequestCount++;
            childAudioRequestStartedAt = Date.now();
        }
    });
    await page.goto('/0-50/');
    await page.evaluate(() => {
        currentWordNumber = 15;
        displayCurrentWord().then(playPronunciation);
    });
    await page.waitForFunction(() => {
        const image = document.getElementById('wordImage');
        return image.alt === 'baby' && image.style.visibility === 'visible';
    }, null, { timeout: 5000 });
    expect(childAudioRequestCount).toBe(0);

    const childAudioRequestFinished = page.waitForEvent(
        'requestfinished',
        request => request.url().endsWith('/child.mp3')
    );
    await page.evaluate(() => nextWord());
    await childAudioRequestFinished;
    const pendingMs = Date.now() - childAudioRequestStartedAt;
    await page.waitForFunction(() => {
        const audio = preloadedAudio.get('child.mp3');
        return currentWordNumber === 16 && audio && audio.src.startsWith('blob:')
            && !audio.paused && audio.currentTime > 0;
    }, null, { timeout: 5000 });
    expect(childAudioRequestCount).toBe(1);
    expect(pendingMs).toBeGreaterThanOrEqual(8000);
    console.log('Slow child.mp3 request completed after (ms):', pendingMs);
});
