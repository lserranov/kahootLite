import { test, expect } from '@playwright/test';
import { seedQuiz, hostSeededQuiz, joinAs } from './helpers';

test.describe('Quiz answer flow', () => {
  // ─── Test 1: Create quiz via UI and open the lobby ───────────────────────
  test('creates a quiz via the creator and opens the lobby', async ({
    page,
  }) => {
    await page.goto('/#/create');
    await page.getByLabel('Quiz title').fill('World Capitals');
    await page.getByLabel('Question text').fill('Capital of France?');
    await page.getByPlaceholder('Option A').fill('Paris');
    await page.getByPlaceholder('Option B').fill('Berlin');
    await page.getByPlaceholder('Option C').fill('Madrid');
    await page.getByPlaceholder('Option D').fill('Rome');
    // Paris (Option A) is the default correct answer (index 0)

    await page.getByRole('button', { name: /Save .* host/i }).click();

    await page.waitForURL(/#\/host\//);
    const pin = (await page.locator('.big-code').first().innerText()).trim();
    expect(pin).toMatch(/^[A-Z0-9]{6}$/);
  });

  // ─── Test 2: Join with a valid nickname ──────────────────────────────────
  test('player joins with a valid nickname and sees waiting screen', async ({
    page,
    context,
  }) => {
    await seedQuiz(page);
    const code = await hostSeededQuiz(page);

    const player = await context.newPage();
    await joinAs(player, code, 'TestPlayer');

    await expect(player.getByText(/Waiting for the host/i)).toBeVisible();
    await expect(page.getByText('TestPlayer')).toBeVisible();
  });

  // ─── Test 3: Correct answer ───────────────────────────────────────────────
  test('player answers correctly and sees "Correct!" feedback with points', async ({
    page,
    context,
  }) => {
    await seedQuiz(page); // quiz: "Capital of France?" — correctIndex: 0 (Paris)
    const code = await hostSeededQuiz(page);

    const player = await context.newPage();
    await joinAs(player, code, 'Alice');

    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(player.getByText('Capital of France?')).toBeVisible();

    // Select the correct answer
    await player.getByRole('button', { name: /Paris/ }).click();
    await expect(player.getByText(/Locked in/i)).toBeVisible();

    // Host reveals answer
    await page.getByRole('button', { name: 'Reveal answer' }).click();

    await expect(player.getByText(/✓ Correct!/i)).toBeVisible();
    // Player should have scored points (header does not show 0 pts)
    await expect(player.locator('.game-header')).not.toContainText('0 pts');
  });

  // ─── Test 4: Wrong answer ─────────────────────────────────────────────────
  test('player answers incorrectly and sees "Not this time" feedback with zero points', async ({
    page,
    context,
  }) => {
    await seedQuiz(page); // correct answer is Paris (index 0)
    const code = await hostSeededQuiz(page);

    const player = await context.newPage();
    await joinAs(player, code, 'Bob');

    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(player.getByText('Capital of France?')).toBeVisible();

    // Select a wrong answer
    await player.getByRole('button', { name: /Berlin/ }).click();
    await expect(player.getByText(/Locked in/i)).toBeVisible();

    // Host reveals answer
    await page.getByRole('button', { name: 'Reveal answer' }).click();

    await expect(player.getByText(/Not this time/i)).toBeVisible();
    await expect(player.locator('.game-header')).toContainText('0 pts');
  });

  // ─── Test 5: No answer selected (host reveals early) ─────────────────────
  test('host reveals before player answers — player sees "Out of time" and scores zero', async ({
    page,
    context,
  }) => {
    await seedQuiz(page);
    const code = await hostSeededQuiz(page);

    const player = await context.newPage();
    await joinAs(player, code, 'Carlos');

    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(player.getByText('Capital of France?')).toBeVisible();

    // Host advances without the player selecting anything
    await page.getByRole('button', { name: 'Reveal answer' }).click();

    await expect(player.getByText(/Out of time/i)).toBeVisible();
    await expect(player.locator('.game-header')).toContainText('0 pts');
  });

  // ─── Test 6: Full end-to-end flow (correct + incorrect + skipped) ─────────
  test('full answer flow — correct, incorrect, and skipped answers resolve consistently', async ({
    page,
    context,
  }) => {
    const quiz = {
      id: 'quiz-answer-flow',
      title: 'Answer Flow Quiz',
      questions: [
        {
          id: 'q1',
          text: 'Capital of France?',
          options: ['Paris', 'Berlin', 'Madrid', 'Rome'],
          correctIndex: 0,
          timeLimit: 30,
        },
        {
          id: 'q2',
          text: 'Capital of Germany?',
          options: ['Vienna', 'Berlin', 'Zurich', 'Prague'],
          correctIndex: 1,
          timeLimit: 30,
        },
      ],
      createdAt: 0,
      updatedAt: 0,
    };
    await seedQuiz(page, quiz);
    const code = await hostSeededQuiz(page);

    const alice = await context.newPage(); // will answer Q1 correctly, skip Q2
    const bob = await context.newPage();   // will answer Q1 incorrectly, skip Q2
    await joinAs(alice, code, 'Alice');
    await joinAs(bob, code, 'Bob');

    await page.getByRole('button', { name: 'Start game' }).click();

    // --- Q1: Capital of France? ---
    await expect(alice.getByText('Capital of France?')).toBeVisible();
    await expect(bob.getByText('Capital of France?')).toBeVisible();

    await alice.getByRole('button', { name: /Paris/ }).click();  // correct
    await bob.getByRole('button', { name: /Madrid/ }).click();   // wrong
    await page.getByRole('button', { name: 'Reveal answer' }).click();

    await expect(alice.getByText(/✓ Correct!/i)).toBeVisible();
    await expect(bob.getByText(/Not this time/i)).toBeVisible();

    await page.getByRole('button', { name: /Next question/i }).click();

    // --- Q2: Capital of Germany? — neither player answers ---
    await expect(alice.getByText('Capital of Germany?')).toBeVisible();
    await expect(bob.getByText('Capital of Germany?')).toBeVisible();

    await page.getByRole('button', { name: 'Reveal answer' }).click();

    await expect(alice.getByText(/Out of time/i)).toBeVisible();
    await expect(bob.getByText(/Out of time/i)).toBeVisible();

    // Finalize the game
    await page.getByRole('button', { name: /See final results/i }).click();

    await expect(
      page.getByRole('heading', { name: /Final results/i })
    ).toBeVisible();

    // Alice scored on Q1, Bob scored nothing
    const aliceScore = Number(
      await page
        .locator('.lb-row', { hasText: 'Alice' })
        .locator('.lb-score')
        .innerText()
    );
    const bobScore = Number(
      await page
        .locator('.lb-row', { hasText: 'Bob' })
        .locator('.lb-score')
        .innerText()
    );
    expect(aliceScore).toBeGreaterThan(0);
    expect(bobScore).toBe(0);
    expect(aliceScore).toBeGreaterThan(bobScore);
  });
});
