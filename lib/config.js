// Upgrade saved Kreuzberg settings in the job's configuration object.
// This runs on every job because existing xyOps Plugin configurations are not migrated centrally.
// Keep explicit Xberg values, remove translated aliases, and never log migration warnings.

export function migrateConfig(config) {
	// OCR languages are arrays in Xberg, including Tesseract's optional override.
	// Only touch OCR language fields: keyword extraction still takes a single string.
	for (const options of [config.ocr, config.ocr?.tesseractConfig]) {
		if (options && (typeof(options.language) == 'string')) {
			options.language = options.language.split('+').map(lang => lang.trim()).filter(Boolean);
		}
	}
	
	// Older Tesseract configurations used a boolean for the thresholding method.
	const tesseract = config.ocr?.tesseractConfig;
	if (tesseract && (typeof(tesseract.thresholdingMethod) == 'boolean')) {
		tesseract.thresholdingMethod = tesseract.thresholdingMethod ? 1 : 0;
	}
	
	if (config.chunking) {
		const chunking = config.chunking;
		
		// Xberg enables chunking whenever this block is present.  Removing a disabled
		// legacy block preserves the user's intent instead of unexpectedly enabling it.
		if (chunking.enabled === false) delete config.chunking;
		else {
			delete chunking.enabled;
			
			// Prefer current names, then the original names, then their legacy aliases.
			for (const [oldKey, newKey] of [
				['maxChars', 'maxCharacters'], ['chunkSize', 'maxCharacters'],
				['maxOverlap', 'overlap'], ['chunkOverlap', 'overlap']
			]) {
				if ((chunking[newKey] === undefined) && (chunking[oldKey] !== undefined)) {
					chunking[newKey] = chunking[oldKey];
				}
				delete chunking[oldKey];
			}
			
			// Tokenizer sizing moved from flat fields to a tagged sizing object.
			if ((chunking.sizing === undefined) && (chunking.sizingType !== undefined)) {
				chunking.sizing = { type: chunking.sizingType };
			}
			if (chunking.sizing?.type == 'tokenizer') {
				for (const [oldKey, newKey] of [['sizingModel', 'model'], ['sizingCacheDir', 'cacheDir']]) {
					if ((chunking.sizing[newKey] === undefined) && (chunking[oldKey] !== undefined)) {
						chunking.sizing[newKey] = chunking[oldKey];
					}
				}
			}
			delete chunking.sizingType;
			delete chunking.sizingModel;
			delete chunking.sizingCacheDir;
			
			// Embedding model selectors are tagged objects in the new native binding.
			const model = chunking.embedding?.model;
			if (model && (model.modelType !== undefined)) {
				if (model.type === undefined) {
					model.type = model.modelType;
					if ((model.type == 'preset') && (model.name === undefined)) model.name = model.value;
					if ((model.type == 'custom') && (model.modelId === undefined)) model.modelId = model.value;
					if ((model.type == 'llm') && (model.llm === undefined)) model.llm = { model: model.value };
				}
				delete model.modelType;
				delete model.value;
			}
		}
	}
	
	// Keyword n-gram bounds changed from a tuple to a named object.
	if (Array.isArray(config.keywords?.ngramRange)) {
		const [min, max] = config.keywords.ngramRange;
		config.keywords.ngramRange = { min, max };
	}
	
	// Xberg chooses the layout model itself.  A legacy preset explicitly requested
	// layout detection, so retain that request using the current strategy setting.
	if (['fast', 'accurate'].includes(config.layout?.preset)) {
		if (config.layout.strategy === undefined) config.layout.strategy = 'always';
		delete config.layout.preset;
	}
	
	return config;
}
