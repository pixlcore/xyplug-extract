import { strict as assert } from 'node:assert';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const entry = fileURLToPath(new URL('../index.js', import.meta.url));
const pdf = fileURLToPath(new URL('../document.pdf', import.meta.url));

// Exercise the real plugin process and native Xberg binding using disposable job directories.
// Each test checks the xyOps protocol, not the native library's exact text formatting.
function setup(t) {
	const cwd = mkdtempSync(join(tmpdir(), 'xyplug-extract-test-'));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	copyFileSync(pdf, join(cwd, 'document.pdf'));
	writeFileSync(join(cwd, 'source.html'), '<html><body><h1>Upgrade check</h1><p>Hello xyOps.</p></body></html>');
	writeFileSync(join(cwd, 'long.txt'), 'Document extraction preserves useful information for workflow automation. '.repeat(100));
	
	return {
		cwd,
		run(filenames, params = {}) {
			const job = { cwd, params, input: { files: filenames.map(filename => ({ filename })) } };
			const child = spawnSync(process.execPath, [entry], {
				input: JSON.stringify(job), encoding: 'utf8', timeout: 60000
			});
			assert.equal(child.status, 0, child.stderr || child.error?.message);
			const records = child.stdout.trim().split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
			return { result: records.at(-1), records, stdout: child.stdout };
		}
	};
}

test('single-file output unwraps Xberg and preserves filename and metadata', t => {
	const { run } = setup(t);
	const { result, records } = run(['document.pdf']);
	assert.equal(result.code, 0);
	assert.equal(result.xy, 1);
	assert.equal(result.data.filename, 'document.pdf');
	assert.equal(result.data.mimeType, 'application/pdf');
	assert.equal(result.data.metadata.format.pageCount, 1);
	assert.match(result.data.content, /Denny Gunawan/);
	assert.equal(result.data.results, undefined);
	assert.equal(result.data.extractions, undefined);
	assert.deepEqual(records.slice(0, -1), [{ xy: 1, progress: 1 }]);
});

test('batch output, file attachments, and local filenames survive the migration', t => {
	const { cwd, run } = setup(t);
	const filename = 'https:invoice #1?.html';
	copyFileSync(join(cwd, 'source.html'), join(cwd, filename));
	const { result } = run([filename], { batch: true, files: true, config: { outputFormat: 'markdown' } });
	assert.equal(result.code, 0);
	assert.equal(result.data.extractions.length, 1);
	assert.equal(result.data.extractions[0].filename, filename);
	assert.match(result.data.extractions[0].content, /# Upgrade check/);
	assert.deepEqual(result.files, ['https:invoice #1?.txt']);
	assert.equal(readFileSync(join(cwd, result.files[0]), 'utf8'), result.data.extractions[0].content + '\n');
});

test('legacy OCR and chunking settings produce the same output as current settings', t => {
	const { run } = setup(t);
	const legacy = run(['long.txt'], { config: {
		ocr: { backend: 'tesseract', language: 'eng', tesseractConfig: { psm: 3 } },
		chunking: { maxChars: 100, maxOverlap: 0, sizingType: 'characters' },
		keywords: { ngramRange: [1, 1] }
	} });
	const modern = run(['long.txt'], { config: {
		ocr: { backend: 'tesseract', language: ['eng'], tesseractConfig: { psm: 3 } },
		chunking: { maxCharacters: 100, overlap: 0, sizing: { type: 'characters' } },
		keywords: { ngramRange: { min: 1, max: 1 } }
	} });
	assert.equal(legacy.result.code, 0);
	assert.equal(modern.result.code, 0);
	assert.deepEqual(legacy.result.data.chunks, modern.result.data.chunks);
	assert.deepEqual(legacy.result.data.extractedKeywords, modern.result.data.extractedKeywords);
	assert.ok(legacy.result.data.chunks.length > 10);
	assert.ok(legacy.result.data.chunks.every(chunk => chunk.content.length <= 100));
	// Inspect log lines only; Xberg's result includes a processingWarnings field.
	const log = legacy.stdout.split('\n').filter(line => !line.startsWith('{')).join('\n');
	assert.doesNotMatch(log, /warning|migrat|deprecated/i);
});

test('disabled legacy chunking does not create chunks', t => {
	const { run } = setup(t);
	const { result } = run(['long.txt'], { config: { chunking: { enabled: false, maxChars: 100 } } });
	assert.equal(result.code, 0);
	assert.equal(result.data.chunks, undefined);
});

test('partial failures retain successful files, errors, and progress', t => {
	const { run } = setup(t);
	const { result, records } = run(['missing.pdf', 'source.html']);
	assert.equal(result.code, 0);
	assert.equal(result.data.extractions.length, 2);
	assert.match(result.data.extractions[0].error, /No such file/);
	assert.match(result.data.extractions[1].content, /Hello xyOps/);
	assert.deepEqual(records.slice(0, -1), [{ xy: 1, progress: 0.5 }, { xy: 1, progress: 1 }]);
});

test('all failed files and empty input keep the existing failure protocol', t => {
	const { run } = setup(t);
	const failed = run(['missing.pdf']).result;
	assert.equal(failed.code, 1);
	assert.equal(failed.data.filename, 'missing.pdf');
	assert.ok(failed.data.error);
	assert.equal(run([]).result.code, 1);
});
