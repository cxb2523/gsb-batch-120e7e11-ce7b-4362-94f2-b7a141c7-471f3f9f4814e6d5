/**
 * Load the real BeepMini engine plus the mapper plugin into an isolated VM.
 *
 * Scripts the engine would normally run in a browser (audio, images, canvas
 * rasterization) are replaced with recording stubs. Everything else - config,
 * tilemaps, ECS, input, scenes, and the complete mapper plugin source - is the
 * actual shipped code, loaded in the same order build.mjs concatenates it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join( dirname( fileURLToPath( import.meta.url ) ), '..' );
const SRC = join( ROOT, 'src' );

function listFiles( relativeDir ) {
	const dir = join( SRC, relativeDir );
	return readdirSync( dir )
		.filter( name => statSync( join( dir, name ) ).isFile() && name.endsWith( '.js' ) )
		.sort()
		.map( name => join( dir, name ) );
}

/** Plugin files in the order build.mjs emits: root files, then subdirectories. */
function pluginFiles( pluginName ) {
	const root = join( SRC, 'plugins', pluginName );
	const rootFiles = readdirSync( root )
		.filter( name => name.endsWith( '.js' ) && statSync( join( root, name ) ).isFile() )
		.sort();
	const subDirs = readdirSync( root )
		.filter( name => statSync( join( root, name ) ).isDirectory() )
		.sort();
	const files = rootFiles.map( name => join( root, name ) );
	for ( const dir of subDirs ) {
		files.push( ...listFiles( join( 'plugins', pluginName, dir ) ) );
	}
	return files;
}

function coreFiles() {
	const ordered = [
		join( SRC, 'b8.js' ),
		join( SRC, 'config.js' ),
		join( SRC, 'public.js' ),
		join( SRC, 'public-async.js' ),
		join( SRC, 'internal', 'hooks.js' )
	];
	return [ ...ordered, ...listFiles( 'internal' ) ];
}

function libraryFiles() {
	return listFiles( 'libraries' );
}

/** Minimal canvas context that records calls; no rasterization is needed. */
function makeContextRecorder() {
	const calls = [];
	const state = [];
	const ctx = {
		fillStyle: '', strokeStyle: '', globalCompositeOperation: 'source-over',
		imageSmoothingEnabled: false, imageSmoothingQuality: 'pixelated',
		save() { state.push( this.fillStyle ); },
		restore() { this.fillStyle = state.pop(); },
		translate( ...args ) { calls.push( { kind: 'translate', args } ); },
		rotate( ...args ) { calls.push( { kind: 'rotate', args } ); },
		scale( ...args ) { calls.push( { kind: 'scale', args } ); },
		clip() {},
		clearRect() {},
		fillRect( ...args ) { calls.push( { kind: 'fill', args, color: this.fillStyle } ); },
		strokeRect() {},
		drawImage( image, ...args ) { calls.push( { kind: 'image', image, args } ); },
		putImageData() {},
		getImageData( x, y, w, h ) { return { width: w, height: h, data: new Uint8ClampedArray( w * h * 4 ) }; },
		resetTransform() {},
		createRadialGradient() { return { addColorStop() {} }; },
		createPattern() { return {}; },
		rect() {},
		beginPath() {},
		closePath() {},
		fill() {},
		measureText( text ) { return { width: String( text ).length * 6 }; },
	};
	return { ctx, calls, state };
}

/**
 * Load engine and plugins.
 *
 * @param {Object} [options]
 * @param {string[]} [options.plugins=['mapper']] Plugins to concatenate after
 *   the engine core, matching build.mjs's plugin build order.
 * @param {Object<string, number>} [options.config] Engine config overrides.
 * @returns {Object} Engine, mapper global, context and helpers.
 */
export function loadEngine( options = {} ) {
	const plugins = options.plugins ?? [ 'mapper' ];
	const clock = { now: 1000 };
	const storage = new Map();
	const intervals = new Map();
	const timeouts = new Map();
	const frames = new Map();
	let nextTimer = 1;
	let nextFrame = 1;

	const document = new EventTarget();
	const windowTarget = new EventTarget();
	const canvas = new EventTarget();
	Object.assign( canvas, {
		width: 72, height: 60, style: {},
		setPointerCapture() {},
		getContext: () => recording.ctx,
		getBoundingClientRect: () => ( { left: 10, top: 20, width: 144, height: 120 } ),
	} );

	const recording = makeContextRecorder();

	// Class used by engine validation for canvas contexts.
	class CanvasRenderingContext2D {}
	class HTMLImageElement {}
	class ImageData {}

	const audioStub = () => ( {
		getChannelData: () => new Float32Array( 1 ),
	} );
	class AudioContextStub {
		constructor() { this.destination = {}; this.sampleRate = 44100; this.currentTime = 0; this.state = 'running'; }
		createBuffer( channels, length ) { return { getChannelData: audioStub, length }; }
		createBufferSource() { return { connect() {}, start() {}, stop() {}, buffer: null, onended: null }; }
		createGain() { return { connect() {}, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} } }; }
		resume() { return Promise.resolve(); }
		suspend() { return Promise.resolve(); }
	}

	windowTarget.performance = { now: () => clock.now };
	windowTarget.requestAnimationFrame = callback => { const id = nextFrame++; frames.set( id, callback ); return id; };
	windowTarget.cancelAnimationFrame = id => frames.delete( id );
	windowTarget.innerWidth = 640;
	windowTarget.innerHeight = 480;

	const g = {
		b8: {}, document, window: windowTarget, console,
		Event, CustomEvent, Date, Math, JSON, Promise,
		Uint8ClampedArray, Float32Array, Uint8Array, Uint16Array, Int32Array,
		ArrayBuffer, DataView, TextEncoder, TextDecoder,
		URL, Blob, atob, btoa,
		Path2D: class Path2D { rect() {} },
		CanvasRenderingContext2D, HTMLImageElement, ImageData,
		OffscreenCanvas: class OffscreenCanvas {
			constructor( width, height ) { this.width = width; this.height = height; }
			getContext() { return recording.ctx; }
		},
		AudioContext: AudioContextStub,
		Image: class Image {
			constructor() { this.onload = null; this.onerror = null; }
			set src( value ) { this._src = value; setTimeout( () => this.onerror?.( new Error( 'no images' ) ), 0 ); }
			get src() { return this._src; }
			get width() { return 1; } get height() { return 1; }
		},
		setTimeout: ( callback, delay ) => { const id = nextTimer++; timeouts.set( id, { callback, delay, at: clock.now + ( delay || 0 ) } ); return id; },
		clearTimeout: id => timeouts.delete( id ),
		setInterval: ( callback, delay ) => { const id = nextTimer++; intervals.set( id, { callback, delay } ); return id; },
		clearInterval: id => intervals.delete( id ),
		localStorage: {
			getItem: key => storage.get( key ) ?? null,
			setItem: ( key, value ) => storage.set( key, String( value ) ),
			removeItem: key => storage.delete( key ),
		},
		navigator: { userAgent: 'node', maxTouchPoints: 0 },
		alert: () => {}, prompt: () => null,
		requestAnimationFrame: windowTarget.requestAnimationFrame,
		cancelAnimationFrame: windowTarget.cancelAnimationFrame,
		performance: windowTarget.performance,
	};
	g.globalThis = g;
	g.self = g;

	const context = vm.createContext( g );

	for ( const file of coreFiles() ) {
		vm.runInContext( readFileSync( file, 'utf8' ), context, { filename: file } );
	}
	// src/b8.js declares `const b8 = {}` at script scope, so expose the same
	// object on the VM global for host-side setup.
	vm.runInContext( 'globalThis.__b8 = b8;', context );
	const b8 = g.__b8;
	for ( const file of libraryFiles() ) {
		vm.runInContext( readFileSync( file, 'utf8' ), context, { filename: file } );
	}

	// The libraries create their audio graphs at load time. The stubs above
	// keep that inert; silence playback through the real Sfx/Music objects now.
	vm.runInContext( `
		b8.Sfx.play = function() {};
		b8.Sfx.playFromArray = function() {};
		b8.Music.play = function( song ) { if ( song ) this.currentSong = song; };
		b8.Music.stop = function() {};
		b8.Music.isPlaying = function() { return false; };
	`, context );

	if ( options.config ) {
		Object.assign( b8.CONFIG, options.config );
	}
	b8.CONFIG.SCREEN_WIDTH = b8.CONFIG.SCREEN_COLS * b8.CONFIG.CHR_WIDTH;
	b8.CONFIG.SCREEN_HEIGHT = b8.CONFIG.SCREEN_ROWS * b8.CONFIG.CHR_HEIGHT;
	b8.Core.realCanvas = canvas;
	b8.Core.offCanvas = { width: b8.CONFIG.SCREEN_WIDTH, height: b8.CONFIG.SCREEN_HEIGHT };
	b8.Core.offCtx = recording.ctx;
	b8.Core.realCtx = recording.ctx;
	// Browser initialization (fonts, layout, audio unlock) is out of scope.
	b8.Core.preflight = () => {};
	b8.Core.initScreenshot = () => {};

	// Initialize persistent state and the inventory fields mapper pickups use,
	// and bind keyboard listeners to the stub window.
	vm.runInContext( `b8.State.init( {} ); b8.Inventory.init(); b8.Input.init();`, context );

	for ( const plugin of plugins ) {
		for ( const file of pluginFiles( plugin ) ) {
			vm.runInContext( readFileSync( file, 'utf8' ), context, { filename: file } );
		}
	}

	return {
		b8,
		mapper: vm.runInContext( 'typeof mapper !== "undefined" ? mapper : null', context ),
		evaluate: code => vm.runInContext( code, context ),
		clock, document, window: windowTarget, canvas, storage, intervals, timeouts, frames,
		drawCalls: recording.calls,
		advance( ms ) { clock.now += ms; },
		/** Drain due setTimeout tasks without running forever. */
		flushTimeouts( limit = 1000 ) {
			let ran = 0;
			for ( const [ id, task ] of [ ...timeouts ] ) {
				if ( task.at <= clock.now ) {
					timeouts.delete( id );
					task.callback();
					if ( ++ran >= limit ) break;
				}
			}
			return ran;
		},
		/** Run one scheduled animation frame without sleeping. */
		async advanceFrame( milliseconds = 33 ) {
			const next = frames.entries().next().value;
			if ( !next ) throw new Error( 'No animation frame is scheduled.' );
			const [ id, callback ] = next;
			frames.delete( id );
			clock.now += milliseconds;
			await callback( clock.now );
		},
	};
}
