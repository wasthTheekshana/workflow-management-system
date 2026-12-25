// Checks that every text in the app has a Sinhala and a Tamil translation, with
// the same {placeholders}, and that no translation is left without its text.
// Run with: npm run check:translations
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

export function readTexts() {
  const texts = new Map();
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file));
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 't') {
        const [text] = node.arguments;
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        const place = `${file}:${line + 1}`;
        if (!text || !ts.isStringLiteralLike(text)) {
          throw new Error(`${place}: t() needs its text written out, so that it can be translated`);
        }
        texts.set(text.text, place);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return texts;
}

const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();

function check() {
  const texts = readTexts();
  const problems = [];
  for (const language of ['si', 'ta']) {
    const dictionary = JSON.parse(readFileSync(join(SRC, 'i18n', `${language}.json`), 'utf8'));
    for (const [text, place] of texts) {
      if (!dictionary[text]) problems.push(`${language}: no translation of "${text}" (${place})`);
      else if (placeholders(dictionary[text]) !== placeholders(text)) problems.push(`${language}: other placeholders in "${text}"`);
    }
    for (const text of Object.keys(dictionary)) {
      if (!texts.has(text)) problems.push(`${language}: "${text}" is no longer used`);
    }
  }
  console.log(problems.length ? problems.join('\n') : `All ${texts.size} texts are translated.`);
  process.exitCode = problems.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) check();
