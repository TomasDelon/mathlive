import { test, expect } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  const field = page.locator('#mf-1');
  await field.evaluate((m: MathfieldElement) => m.focus());
  await expect(field.getByRole('textbox')).toBeFocused();
});

for (const term of ['[2pt]x', '[x,y]']) {
  test(
    'removing a horizontal rule keeps ' + term + ' in the next cell',
    async ({ page }) => {
      const field = page.locator('#mf-1');
      const result = await field.evaluate((m: MathfieldElement, term) => {
        m.value = '\\begin{array}{r}1\\\\\\hline ' + term + '\\end{array}';
        m.position = 2;
        const before = m.getValue('ascii-math');
        const changed = m.executeCommand(['toggleArraySeparator', 'row']);
        const saved = m.value;
        m.value = '';
        m.value = saved;
        return { before, changed, saved, after: m.getValue('ascii-math') };
      }, term);
      expect(result.changed).toBe(true);
      expect(result.saved).not.toContain('hline');
      expect(result.after).toBe(result.before);
    }
  );
}

test('rejected separator commands leave content and history alone', async ({
  page,
}) => {
  const result = await page.locator('#mf-1').evaluate((m: MathfieldElement) => {
    m.value = '\\begin{array}{r}1\\\\ 2\\end{array}';
    m.resetUndo();
    m.position = 2;
    const before = m.value;
    const bad = m.executeCommand('toggleArraySeparator', 'other');
    const edge = m.executeCommand(['toggleArraySeparator', 'column']);
    m.addEventListener('beforeinput', (e) => e.preventDefault(), {
      once: true,
    });
    const veto = m.executeCommand(['toggleArraySeparator', 'row']);
    return [bad, edge, veto, before === m.value, m.canUndo()];
  });
  expect(result).toEqual([false, false, false, true, false]);
});

test('Home and Shift+End after splitRow select only the second line', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((m: MathfieldElement) => {
    m.value = 'x=1';
    m.position = 1;
    m.executeCommand('splitRow');
  });
  await page.keyboard.press('Home');
  await expect(field).toHaveJSProperty('position', 2);
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Backspace');
  await expect(field).toHaveJSProperty('value', '\\displaylines{x\\\\ }');
});

for (const first of ['>', '<', '!']) {
  test(
    'undo and redo follow visible states for ' + first + '=',
    async ({ page }) => {
      const field = page.locator('#mf-1');
      const read = () => field.evaluate((m: MathfieldElement) => m.value);
      await page.keyboard.type('x=1');
      const root = await read();
      await page.keyboard.press('Enter');
      const suggestion = await read();
      await page.keyboard.type(first);
      const partial = await read();
      await page.keyboard.type('=');
      const completed = await read();
      expect(completed).not.toBe(partial);
      for (const state of [partial, suggestion, root]) {
        await page.keyboard.press('ControlOrMeta+z');
        expect(await read()).toBe(state);
      }
      for (const state of [suggestion, partial, completed]) {
        await page.keyboard.press('ControlOrMeta+Shift+z');
        expect(await read()).toBe(state);
      }
    }
  );
}

for (const [key, command, position] of [
  ['Backspace', 'deleteBackward', 5],
  ['Delete', 'deleteForward', 4],
] as const)
  test(
    'explicit ' + key + ' keeps its native deletion command',
    async ({ page }) => {
      const field = page.locator('#mf-1');
      const source = String.raw`\begin{gathered}x=1\\ \iff y=2\end{gathered}`;
      const expected = await field.evaluate(
        (mf: MathfieldElement, { source, command, position }) => {
          mf.value = source;
          mf.position = position;
          mf.executeCommand(command);
          const result = [mf.value, mf.position];
          mf.value = source;
          mf.position = position;
          mf.keybindings = [
            {
              key: command === 'deleteBackward' ? '[Backspace]' : '[Delete]',
              command,
            },
          ];
          return result;
        },
        { source, command, position }
      );
      await expect(field.getByRole('textbox')).toBeFocused();
      await page.keyboard.press(key);
      expect(
        await field.evaluate((mf: MathfieldElement) => [mf.value, mf.position])
      ).toEqual(expected);
    }
  );

for (const key of ['F6', 'Shift+Quote'])
  test(
    'explicit row shortcuts work when contextual keys are disabled: ' + key,
    async ({ page }) => {
      const field = page.locator('#mf-1');
      await field.evaluate((mf: MathfieldElement) => {
        mf.experimentalRowContinuation = false;
        mf.smartMode = true;
        mf.value = String.raw`\begin{gathered}x=1\\y=2\end{gathered}`;
        mf.position = 2;
        mf.keybindings = [
          { key: '[F4]', command: 'selectRow' },
          { key: '[F6]', command: 'toggleRowComment' },
          { key: 'shift+[Quote]', command: 'toggleRowComment' },
        ];
      });
      await page.keyboard.press('F4');
      expect(
        await field.evaluate((mf: MathfieldElement) => mf.selection.ranges)
      ).toEqual([[1, 4]]);
      await field.evaluate((mf: MathfieldElement) => {
        mf.position = 4;
      });
      await page.keyboard.press(key);
      await expect(field).toHaveJSProperty('mode', 'text');
      await page.keyboard.type('note');
      expect(
        await field.evaluate((mf: MathfieldElement) => mf.value)
      ).toContain('\\text{note}');
    }
  );
