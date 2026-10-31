import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { migrateConfig } from '../lib/config.js';

test('legacy OCR settings are upgraded in place without changing other languages', () => {
	const config = {
		ocr: {
			language: 'eng + fra',
			tesseractConfig: { language: 'eng', thresholdingMethod: true }
		},
		keywords: { language: 'en', ngramRange: [1, 3] }
	};
	const ocr = config.ocr;
	
	assert.equal(migrateConfig(config), config);
	assert.equal(config.ocr, ocr);
	assert.deepEqual(ocr.language, ['eng', 'fra']);
	assert.deepEqual(ocr.tesseractConfig, { language: ['eng'], thresholdingMethod: 1 });
	assert.deepEqual(config.keywords, { language: 'en', ngramRange: { min: 1, max: 3 } });
});

test('chunking aliases preserve sizes, zero overlap, and tokenizer settings', () => {
	const config = { chunking: {
		enabled: true, maxChars: 120, maxOverlap: 0,
		sizingType: 'tokenizer', sizingModel: 'test/tokenizer', sizingCacheDir: '/tmp/tokenizer-cache'
	} };
	const chunking = config.chunking;
	
	migrateConfig(config);
	assert.equal(config.chunking, chunking);
	assert.deepEqual(chunking, {
		maxCharacters: 120, overlap: 0,
		sizing: { type: 'tokenizer', model: 'test/tokenizer', cacheDir: '/tmp/tokenizer-cache' }
	});
	assert.deepEqual(migrateConfig({ chunking: { chunkSize: 90, chunkOverlap: 10 } }), {
		chunking: { maxCharacters: 90, overlap: 10 }
	});
});

test('disabled legacy chunking stays disabled', () => {
	const config = { chunking: { enabled: false, maxChars: 100 }, outputFormat: 'markdown' };
	assert.deepEqual(migrateConfig(config), { outputFormat: 'markdown' });
});

test('modern settings take precedence over legacy aliases', () => {
	const config = { chunking: {
		maxCharacters: 300, maxChars: 200, chunkSize: 100,
		overlap: 0, maxOverlap: 20, chunkOverlap: 10,
		sizing: { type: 'tokenizer', model: 'new/model', cacheDir: '/new/cache' },
		sizingType: 'characters', sizingModel: 'old/model', sizingCacheDir: '/old/cache',
		embedding: { model: { type: 'preset', name: 'quality', modelType: 'custom', value: 'old/model' } }
	} };
	
	migrateConfig(config);
	assert.deepEqual(config.chunking, {
		maxCharacters: 300, overlap: 0,
		sizing: { type: 'tokenizer', model: 'new/model', cacheDir: '/new/cache' },
		embedding: { model: { type: 'preset', name: 'quality' } }
	});
});

test('legacy embedding selectors are upgraded without changing their models', () => {
	for (const [legacy, expected] of [
		[{ modelType: 'preset', value: 'fast' }, { type: 'preset', name: 'fast' }],
		[{ modelType: 'custom', value: 'test/model', dimensions: 384 }, { type: 'custom', modelId: 'test/model', dimensions: 384 }],
		[{ modelType: 'llm', value: 'test-model' }, { type: 'llm', llm: { model: 'test-model' } }]
	]) {
		const config = { chunking: { embedding: { model: legacy } } };
		migrateConfig(config);
		assert.equal(config.chunking.embedding.model, legacy);
		assert.deepEqual(legacy, expected);
	}
});

test('legacy layout presets keep detection enabled and honor modern strategy', () => {
	for (const preset of ['fast', 'accurate']) {
		assert.deepEqual(migrateConfig({ layout: { preset, confidenceThreshold: 0.4 } }), {
			layout: { strategy: 'always', confidenceThreshold: 0.4 }
		});
	}
	assert.deepEqual(migrateConfig({ layout: { preset: 'fast', strategy: 'auto' } }), {
		layout: { strategy: 'auto' }
	});
});

test('migration is idempotent and leaves current and unrelated settings intact', () => {
	const config = {
		ocr: { language: ['eng'], tesseractConfig: { psm: 3, thresholdingMethod: 2 } },
		chunking: { maxCharacters: 100, overlap: 0, sizing: { type: 'characters' } },
		keywords: { language: 'en', ngramRange: { min: 1, max: 2 } },
		pdfOptions: { passwords: ['test'], extractMetadata: false },
		layout: { strategy: 'auto' }
	};
	const original = structuredClone(config);
	
	migrateConfig(config);
	migrateConfig(config);
	assert.deepEqual(config, original);
	assert.deepEqual(migrateConfig({}), {});
	assert.deepEqual(migrateConfig({ ocr: null, chunking: null }), { ocr: null, chunking: null });
});
