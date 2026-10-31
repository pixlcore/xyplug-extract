#!/usr/bin/env node

// Extract anything from any file
// A xyOps Plugin utilizing the amazing Xberg library
// MIT License

import { writeFileSync, globSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extract, ExtractInputKind } from '@xberg-io/xberg';
import { migrateConfig } from './lib/config.js';

// read job data from stdin
const chunks = [];
for await (const chunk of process.stdin) { chunks.push(chunk); }
let job = JSON.parse( chunks.join('') );
let params = job.params || {};
let config = params.config || {
	ocr: {
		backend: 'tesseract',
		language: ['eng'],
		tesseractConfig: {
			psm: 3
		}
	}
};

// Silently upgrade legacy settings in place before handing them to Xberg.
// Saved Plugin parameters may still contain Kreuzberg settings for years to come.
migrateConfig(config);

// set the cwd to the job's temp dir, as xyrun doesn't do it for us
process.chdir( job.cwd );

// debug info
if (params.debug) {
	console.log( "----\nDEBUG INFO:" );
	console.log( "Job Params: " + JSON.stringify(job.params) );
	console.log( "The current working directory is: " + process.cwd() );
	console.log( "The job working directory is: " + job.cwd );
	console.log( "The current date/time for our job is: " + (new Date(job.now * 1000)).toString() );
	
	// report if we got input
	if (job.input && job.input.data) {
		console.log( "Received input data: " + JSON.stringify(job.input.data) );
	}
	if (job.input && job.input.files && job.input.files.length) {
		console.log( "Received input files: " + JSON.stringify(job.input.files) );
		console.log( "Glob: " + JSON.stringify( globSync('*') ) );
	}
	console.log("----");
}

// make sure we actually have files
if (!job.input || !job.input.files || !job.input.files.length) {
	console.log( JSON.stringify({ xy: 1, code: 1, description: "No input files provided to job." }) );
	process.exit(0);
}

// init structured output
let output = {
	extractions: []
};
let files = [];

// loop over files
let num_files = job.input.files.length;
let num_errors = 0;
console.log(`Starting processing on ${num_files} files...`);

// Await each extraction in order so progress and per-file error handling stay unchanged.
for (const [idx, file] of job.input.files.entries()) {
	console.log("Processing file: " + file.filename);
	let result = {};
	try {
		// Explicit file URLs keep input filenames local, even if they contain URI-like text.
		const response = await extract({
			kind: ExtractInputKind.Uri,
			uri: pathToFileURL( resolve(file.filename) ).href
		}, config);
		
		// Unwrap Xberg's envelope while retaining one xyOps extraction per input file.
		// Never report a returned error as success or silently discard extra documents.
		if (response.errors?.length) {
			throw new Error( response.errors.map(err => err.message).join('; ') );
		}
		if (response.results?.length !== 1) {
			throw new Error(`Expected one extracted document, received ${response.results?.length || 0}.`);
		}
		result = response.results[0];
	}
	catch (err) {
		console.log('' + err);
		result.error = '' + err;
		num_errors++;
	}
	
	result.filename = file.filename;
	if (result.content && (typeof(result.content) == 'string')) {
		// convert dos line endings
		result.content = result.content.replace(/\r\n/g, "\n");
		
		// write output files if desired
		if (params.files) {
			let outfile = file.filename.match(/\.\w+$/) ? file.filename.replace(/\.\w+$/, '.txt') : `${file.filename}.txt`;
			writeFileSync( outfile, result.content + "\n" );
			files.push(outfile);
		}
	}
	output.extractions.push(result);
	
	// update job progress
	console.log( JSON.stringify({ xy: 1, progress: (idx + 1) / num_files }) );
}

console.log(`Processing complete.`);

// simplify output if only a single file, and not in batch mode
if ((output.extractions.length == 1) && !params.batch) {
	output = output.extractions[0];
}

// job complete
if (num_errors == job.input.files.length) {
	// all files failed
	console.log( JSON.stringify({ xy: 1, code: 1, description: "All files failed extraction. See job output or data for details.", data: output, files }) );
}
else {
	// at least one file succeeded
	console.log( JSON.stringify({ xy: 1, code: 0, data: output, files }) );
}
