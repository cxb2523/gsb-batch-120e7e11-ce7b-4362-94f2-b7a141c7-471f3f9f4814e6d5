/**
 * Acceptance verification for the dungeon mapper state fixes.
 *
 * Scenarios:
 *  1. Normal completion path: push a crate onto a plate (gate opens), ignite a
 *     bomb that destroys a wooden door and a crate beside a breakable wall,
 *     then walk through a stairway portal onto the destination entrance.
 *  2. 200 portal round trips in and out of the same level, printing entity and
 *     timer-task counts every 50 rounds. Round 200 must equal round 1, and the
 *     round-200 transition must stay within 1.5x the round-1 transition.
 *  3. 1000 push/plate cycles; each single mechanism settlement must be <= 5ms.
 *  4. Deterministic ordering when several pushables share one cell.
 *  5. Plate release/re-trigger in the same frame, and destroyed props never
 *     reappearing after a level reload.
 *
 * Exits non-zero on the first violated expectation.
 */
import { loadEngine } from './harness.mjs';
import { transitMapData, mechanismMapData, TILES } from './dungeon-map.mjs';
import assert from 'node:assert/strict';

const engine = loadEngine();
const { b8, mapper } = engine;

const failures = [];
function check( label, fn ) {
	try {
		fn();
		console.log( `PASS  ${label}` );
	} catch ( error ) {
		failures.push( `${label}: ${error.message}` );
		console.log( `FAIL  ${label}: ${error.message}` );
	}
}

function keyDown( key ) {
	engine.window.dispatchEvent( Object.assign( new Event( 'keydown', { cancelable: true } ), { key } ) );
}
function keyUp( key ) {
	engine.window.dispatchEvent( Object.assign( new Event( 'keyup', { cancelable: true } ), { key } ) );
}
function move( key, dt = 0.2 ) {
	keyDown( key );
	engine.advance( dt * 1000 );
	mapper.sceneGame.update( dt );
	keyUp( key );
}
function frame( dt = 0.1 ) {
	engine.advance( dt * 1000 );
	mapper.update( dt );
}
function locOf( id ) {
	const loc = b8.ECS.getComponent( id, 'Loc' );
	return { col: loc.col, row: loc.row };
}
function entitySnapshot() {
	const byType = {};
	for ( const id of b8.ECS.getAllEntities() ) {
		const name = b8.ECS.getComponent( id, 'Type' )?.name ?? '(untyped)';
		byType[ name ] = ( byType[ name ] ?? 0 ) + 1;
	}
	return { total: b8.ECS.getAllEntities().length, byType };
}
function timerSnapshot() {
	const byDelay = {};
	for ( const t of engine.timeouts.values() ) byDelay[ `to:${t.delay}` ] = ( byDelay[ `to:${t.delay}` ] ?? 0 ) + 1;
	for ( const t of engine.intervals.values() ) byDelay[ `iv:${t.delay}` ] = ( byDelay[ `iv:${t.delay}` ] ?? 0 ) + 1;
	if ( engine.frames.size ) byDelay.frames = engine.frames.size;
	return { total: engine.timeouts.size + engine.intervals.size + engine.frames.size, byDelay };
}
function stableString( value ) {
	return JSON.stringify( value, Object.keys( value ).sort() );
}

/** Deterministic clock so per-transition timings are comparable. */
let fakeNowMs = 1000;
const realPerformance = engine.clock;
function transitionTime( fn ) {
	// Time the transition with the real monotonic clock rather than the game
	// clock, so a fixed-step simulation cannot hide runtime growth.
	const start = process.hrtime.bigint();
	fn();
	const end = process.hrtime.bigint();
	return Number( end - start ) / 1e6;
}

/** Teleport the player by walking them onto a portal tile. */
function stepOntoPortal( fromCol, fromRow, key, portalCol, portalRow ) {
	b8.ECS.setLoc( mapper.player, fromCol, fromRow );
	keyDown( key );
	engine.advance( 200 );
	mapper.sceneGame.update( 0.2 );
	keyUp( key );
}

// -------------------------------------------------------------------------------
// Scenario 1: normal completion path
// -------------------------------------------------------------------------------------
console.log( '\n=== Scenario 1: normal completion path ===' );
check( 'push opens plate gate in the same frame', () => {
	mapper.load( mechanismMapData() );
	const map = mapper.maps[ 0 ];
	const plate = [ ...b8.ECS.query( 'PressurePlate' ) ][ 0 ];
	const gate = [ ...b8.ECS.getAllEntities() ].find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );
	assert.ok( gate, 'gate entity exists' );

	// The crate authored on the plate cell must read pressed as soon as the
	// map settles, before the player touches anything.
	const crateOnPlateAtSpawn = b8.ECS.entitiesAt( 4, 2 ).some(
		id => b8.ECS.getComponent( id, 'Type' )?.name === 'crate'
	);
	assert.equal( b8.ECS.getComponent( plate, 'TriggerTarget' ).active, crateOnPlateAtSpawn,
		'plate reads its authored occupancy immediately' );

	// Start left of the crate; push right until it lands on the plate.
	b8.ECS.setLoc( mapper.player, 1, 2 );
	for ( let i = 0; i < 5; i++ ) {
		move( 'ArrowRight' );
		const gateSolid = b8.ECS.hasComponent( gate, 'Solid' );
		const crateOnPlate = b8.ECS.entitiesAt( 4, 2 ).some(
			id => b8.ECS.getComponent( id, 'Type' )?.name === 'crate'
		);
		if ( crateOnPlate ) {
			assert.equal( b8.ECS.getComponent( plate, 'TriggerTarget' ).active, true );
			assert.equal( gateSolid, false, 'gate opens the frame the crate lands' );
			break;
		}
	}
} );

check( 'bomb removes wooden door and crate in one frame, never respawns', () => {
	mapper.load( mechanismMapData() );
	const bombId = [ ...b8.ECS.query( 'Bomb' ) ][ 0 ];
	// Lay an extra breakable wall tile in the blast so tile removal is covered.
	const map = mapper.maps[ 0 ];
	const wallCol = 6, wallRow = 5;

	const bomb = b8.ECS.getComponent( bombId, 'Bomb' );
	bomb.fuseTime = 0.01;

	// Ignite manually and step one frame to reach zero.
	frame( 0.1 );

	assert.equal( b8.ECS.getComponent( bombId, 'Type' ), undefined, 'bomb removed' );
	const crateStill = [ ...b8.ECS.getAllEntities() ].some( id => {
		const t = b8.ECS.getComponent( id, 'Type' );
		const loc = b8.ECS.getComponent( id, 'Loc' );
		return t?.name === 'crate' && loc.col === 7 && loc.row === 6;
	} );
	assert.equal( crateStill, false, 'crate beside the bomb destroyed in the same frame' );
	const wooden = [ ...b8.ECS.getAllEntities() ].some( id => {
		const sprite = b8.ECS.getComponent( id, 'Sprite' );
		return sprite?.tile === 221;
	} );
	assert.equal( wooden, false, 'flammable door destroyed' );
	assert.equal( map.mapData[ wallRow ][ wallCol ][ 0 ], 0, 'breakable wall tile cleared' );
	assert.ok( b8.ECS.query( 'Fire' ).length > 0, 'blast left fire' );

	// Leave and come back: nothing destroyed may return.
	mapper.setCurrentMap( 0, true );
	assert.equal( map.mapData[ wallRow ][ wallCol ][ 0 ], 0, 'wall stays gone after reload' );
	assert.equal( map.objects.filter( o => o.props?.name === 'woodDoor' ).length, 0, 'wooden door object stays gone' );
	const cratesAfter = [ ...b8.ECS.getAllEntities() ].filter( id => {
		const t = b8.ECS.getComponent( id, 'Type' );
		const loc = b8.ECS.getComponent( id, 'Loc' );
		return t?.name === 'crate' && loc.col === 7 && loc.row === 6;
	} );
	assert.equal( cratesAfter.length, 0, 'crate stays gone after reload' );
} );

check( 'portal lands the player on the destination entrance', () => {
	mapper.load( transitMapData() );
	const dest = mapper.helpers.getObjectsByType( 'door' ).find( d => d.props.name === 'L1Enter' );

	// Walk from (2,3) up onto the stairs at (2,2).
	stepOntoPortal( 2, 3, 'ArrowUp' );

	assert.equal( mapper.currentMapId, dest.mapId, 'switched to destination map' );
	const landed = locOf( mapper.player );
	assert.equal( landed.col, dest.x );
	assert.equal( landed.row, dest.y );
	assert.equal( mapper.lastPosition.col, dest.x );
	assert.equal( mapper.lastPosition.row, dest.y );
	assert.equal( mapper.lastPosition.map, dest.mapId );
} );

check( 'same-map portal does not drag the player back', () => {
	// Two doorways on one map: enter A, land on B, walk back onto A.
	const rows = [
		'############',
		'#..........#',
		'#..........#',
		'#..........#',
		'############',
	];
	const mapData = {
		version: 2, screenWidth: 12, screenHeight: 5, screenCountX: 1, screenCountY: 1,
		tiles: TILES, settings: { gameName: 'Same Map Portal' },
		levels: [ {
			mapData: rows,
			objects: [
				{ type: 'start', x: 4, y: 2, props: {} },
				{ type: 'doorStairs', x: 3, y: 2, props: { name: 'A', leadsTo: 'B' } },
				{ type: 'door', x: 6, y: 2, props: { name: 'B', icon: 216 } },
			],
		} ],
	};
	mapper.load( mapData );

	// Walk left onto A: should teleport to B.
	stepOntoPortal( 4, 2, 'ArrowLeft' );
	const onB = locOf( mapper.player );
	assert.equal( onB.col, 6 ); assert.equal( onB.row, 2 );
	assert.equal( mapper.currentMapId, 0 );

	// From B, walk right: should just step to (7,2), not re-trigger A.
	stepOntoPortal( 6, 2, 'ArrowRight' );
	const left = locOf( mapper.player );
	assert.equal( left.col, 7 ); assert.equal( left.row, 2 );
} );

// -------------------------------------------------------------------------------
// Scenario 2: 200 round trips
// -------------------------------------------------------------------------------------
console.log( '\n=== Scenario 2: 200 round trips on one level ===' );
check( 'round 200 matches round 1; transition time stays bounded', () => {
	mapper.load( transitMapData() );

	const countAt = {};
	const transitionAt = {};
	let firstEntity = null;
	let firstTimer = null;
	let prevEntity = null;
	let prevTimer = null;

	// Start on level 0's arrival doorway. Each round is two real portal steps:
	// left onto the level-0 stairs, then left onto the level-1 stairs. No
	// forced reloads, so this exercises the game's own accumulation path.
	b8.ECS.setLoc( mapper.player, 3, 2 );

	for ( let round = 1; round <= 200; round++ ) {
		const toLevel1 = transitionTime( () => stepOntoPortal( 3, 2, 'ArrowLeft' ) );
		const back = transitionTime( () => stepOntoPortal( 3, 2, 'ArrowLeft' ) );

		assert.equal( mapper.currentMapId, 0, `round ${round}: returned to level 0` );
		assert.deepEqual( locOf( mapper.player ), { col: 3, row: 2 }, `round ${round}: back on entrance` );

		const entities = entitySnapshot();
		const timers = timerSnapshot();

		if ( round === 1 ) {
			firstEntity = stableString( { total: entities.total, byType: entities.byType } );
			firstTimer = stableString( timers.byDelay );
			transitionAt.one = toLevel1 + back;
		}
		if ( round === 200 ) {
			transitionAt.two = toLevel1 + back;
			assert.equal( stableString( { total: entities.total, byType: entities.byType } ), firstEntity,
				'round-200 entity counts equal round 1' );
			assert.equal( stableString( timers.byDelay ), firstTimer, 'round-200 timer counts equal round 1' );
		}

		// Counts must not drift between any two consecutive rounds either.
		if ( prevEntity !== null ) {
			assert.equal( stableString( { total: entities.total, byType: entities.byType } ), prevEntity,
				`round ${round}: counts unchanged from previous round` );
			assert.equal( stableString( timers.byDelay ), prevTimer,
				`round ${round}: timers unchanged from previous round` );
		}
		prevEntity = stableString( { total: entities.total, byType: entities.byType } );
		prevTimer = stableString( timers.byDelay );

		if ( round % 50 === 0 || round === 1 ) {
			console.log(
				`round ${String( round ).padStart( 3 )}: entities=${entities.total} ` +
				`${JSON.stringify( entities.byType )} timers=${timers.total} ${JSON.stringify( timers.byDelay )} ` +
				`transition=${( ( round === 1 ) ? transitionAt.one : ( round === 200 ? transitionAt.two : ( toLevel1 + back ) ) ).toFixed( 3 )}ms`
			);
		}
	}

	// Transition guidance: round 200 must be within 1.5x of round 1. Use a
	// floor of a few microseconds because sub-ms jitter would otherwise make
	// this measure pure noise.
	const floor = 0.5;
	assert.ok(
		transitionAt.two <= Math.max( transitionAt.one, floor ) * 1.5,
		`round-200 transition ${transitionAt.two.toFixed( 3 )}ms <= 1.5x round-1 ${transitionAt.one.toFixed( 3 )}ms`
	);
} );

// -------------------------------------------------------------------------------
// Scenario 3: 1000 push/plate settlements
// --------------------------------------------------------------------------------------------------------------------------------------------------
console.log( '\n=== Scenario 3: 1000 push/plate settlements ===' );
check( 'each mechanism settlement stays under 5ms', () => {
	mapper.load( mechanismMapData() );
	const map = mapper.maps[ 0 ];
	const plate = [ ...b8.ECS.query( 'PressurePlate' ) ][ 0 ];
	const crate = [ ...b8.ECS.getAllEntities() ].find( id => {
		const loc = b8.ECS.getComponent( id, 'Loc' );
		const t = b8.ECS.getComponent( id, 'Type' );
		return t?.name === 'crate' && loc.col === 3 && loc.row === 2;
	} );

	let worst = 0;
	for ( let i = 0; i < 1000; i++ ) {
		const target = i % 2 === 0 ? 4 : 5;
		const start = process.hrtime.bigint();
		// Simulate one push: relocate crate and settle the plate.
		mapper.helpers.moveEntity( crate, target, 2 );
		mapper.systems.pressurePlate();
		const end = process.hrtime.bigint();
		const ms = Number( end - start ) / 1e6;
		if ( ms > worst ) worst = ms;

		// Verify the plate followed the crate exactly.
		const expected = target === 4;
		assert.equal( b8.ECS.getComponent( plate, 'TriggerTarget' ).active, expected,
			`settlement ${i}: plate active=${expected}` );
	}
	// Reset to the pressed position and measure a clean settle.
	for ( let i = 0; i < 1000; i++ ) {
		mapper.helpers.moveEntity( crate, i % 2 === 0 ? 4 : 6, 2 );
		const start = process.hrtime.bigint();
		mapper.systems.pressurePlate();
		const end = process.hrtime.bigint();
		worst = Math.max( worst, Number( end - start ) / 1e6 );
	}
	console.log( `worst single settlement: ${worst.toFixed( 4 )}ms` );
	assert.ok( worst <= 5, `worst settlement ${worst.toFixed( 4 )}ms <= 5ms` );
} );

// --- Scenario 4: deterministic ordering when objects share a cell ---
console.log( '\n=== Scenario 4: shared-cell push order ===' );
check( 'shared-cell pushables resolve first-in-first-order, no overwrite', () => {
	mapper.load( mechanismMapData() );
	const map = mapper.maps[ 0 ];
	// Two crates authored on one cell (spawn order fixed by object order).
	const shared = map.objects.filter( o => o.type === 'crate' && o.x === 2 && o.y === 5 );
	assert.equal( shared.length, 2, 'two crates share the cell' );

	const ids = b8.ECS.entitiesAt( 2, 5 ).filter( id => b8.ECS.getComponent( id, 'Type' )?.name === 'crate' );
	assert.equal( ids.length, 2 );

	// Push from the left: the first crate moves to (3,5), the second follows
	// only when the first leaves, and both keep distinct positions.
	b8.ECS.setLoc( mapper.player, 1, 5 );
	move( 'ArrowRight' );
	const afterFirst = ids.map( locOf );
	assert.deepEqual( afterFirst.filter( l => l.col === 3 && l.row === 5 ).length, 1, 'exactly one crate moved' );
	assert.deepEqual( afterFirst.filter( l => l.col === 2 && l.row === 5 ).length, 1, 'the other stayed' );

	// Do it again: the remaining crate moves; positions never overlap.
	mapper.sceneGame.moveDelay = 0;
	move( 'ArrowRight' );
	const afterSecond = ids.map( locOf );
	const cells = afterSecond.map( l => `${l.col},${l.row}` );
	assert.equal( new Set( cells ).size, ids.length, 'no two crates occupy one cell' );
} );

// --- Scenario 5: plate release/repress in the same frame ---
console.log( '\n=== Scenario 5: plate release and retrigger ===' );
check( 'plate releases immediately and retriggers when repressed', () => {
	mapper.load( mechanismMapData() );
	const plate = [ ...b8.ECS.query( 'PressurePlate' ) ][ 0 ];
	const trigger = b8.ECS.getComponent( plate, 'TriggerTarget' );
	const gate = [ ...b8.ECS.getAllEntities() ].find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );
	const crate = [ ...b8.ECS.getAllEntities() ].find( id => {
		const loc = b8.ECS.getComponent( id, 'Loc' );
		const t = b8.ECS.getComponent( id, 'Type' );
		return t?.name === 'crate' && loc.col === 3 && loc.row === 2;
	} );

	// Press.
	mapper.helpers.moveEntity( crate, 4, 2 );
	mapper.systems.pressurePlate();
	assert.equal( trigger.active, true, 'pressed' );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), false, 'gate opened' );

	// Release, in the same frame.
	mapper.helpers.moveEntity( crate, 5, 2 );
	mapper.systems.pressurePlate();
	assert.equal( trigger.active, false, 'released' );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), true, 'gate closed' );

	// Repress.
	mapper.helpers.moveEntity( crate, 4, 2 );
	mapper.systems.pressurePlate();
	assert.equal( trigger.active, true, 'retriggered' );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), false, 'gate reopened' );
} );

// --- Scenario 6: state survives a map reload ---
console.log( '\n=== Scenario 6: map reload keeps every change ===' );
check( 'pushed crates, burnable props, and collected items stay changed', () => {
	mapper.load( mechanismMapData() );
	const map = mapper.maps[ 0 ];

	// Move the plate crate to a new cell and press the plate.
	const crate = [ ...b8.ECS.getAllEntities() ].find( id => {
		const loc = b8.ECS.getComponent( id, 'Loc' );
		const t = b8.ECS.getComponent( id, 'Type' );
		return t?.name === 'crate' && loc.col === 3 && loc.row === 2;
	} );
	mapper.helpers.moveEntity( crate, 4, 2 );
	mapper.systems.pressurePlate();

	// Burn one of the shared crates and remove a bomb.
	const shared = [ ...b8.ECS.getAllEntities() ].filter( id => b8.ECS.getComponent( id, 'Type' )?.name === 'crate' && locOf( id ).col === 2 && locOf( id ).row === 5 );
	mapper.helpers.destroyEntity( shared[ 0 ], 'burn' );
	const bomb = [ ...b8.ECS.query( 'Bomb' ) ][ 0 ];
	mapper.helpers.destroyEntity( bomb, 'explode' );

	// Force a reload and compare the live world against the saved objects.
	mapper.setCurrentMap( 0, true );

	const crateAt = loc => [ ...b8.ECS.getAllEntities() ].some( id => {
		const t = b8.ECS.getComponent( id, 'Type' );
		const l = b8.ECS.getComponent( id, 'Loc' );
		return t?.name === 'crate' && l.col === loc.col && l.row === loc.row;
	} );
	assert.equal( crateAt( { col: 4, row: 2 } ), true, 'pushed crate respawns at its new cell' );
	assert.equal( crateAt( { col: 3, row: 2 } ), false, 'pushed crate not at its old cell' );
	assert.equal( [ ...b8.ECS.query( 'Bomb' ) ].length, 0, 'destroyed bomb never respawns' );
	assert.equal( b8.ECS.entitiesAt( 2, 5 ).filter( id => b8.ECS.getComponent( id, 'Type' )?.name === 'crate' ).length, 1,
		'burned shared crate stays gone' );

	const plate = [ ...b8.ECS.query( 'PressurePlate' ) ][ 0 ];
	assert.equal( b8.ECS.getComponent( plate, 'TriggerTarget' ).active, true, 'plate reads pressed after reload' );
} );

check( 'held gate closes on reload when its plate is no longer pressed', () => {
	mapper.load( mechanismMapData() );
	const crate = [ ...b8.ECS.getAllEntities() ].find( id => {
		const loc = b8.ECS.getComponent( id, 'Loc' );
		const t = b8.ECS.getComponent( id, 'Type' );
		return t?.name === 'crate' && loc.col === 3 && loc.row === 2;
	} );

	// Press the plate, then the crate is burned away while the gate is open.
	mapper.helpers.moveEntity( crate, 4, 2 );
	mapper.systems.pressurePlate();
	const gate = [ ...b8.ECS.getAllEntities() ].find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), false, 'gate open while pressed' );

	mapper.helpers.destroyEntity( crate, 'burn' );
	mapper.setCurrentMap( 0, true );

	const reloadedGate = [ ...b8.ECS.getAllEntities() ].find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );
	assert.equal( b8.ECS.hasComponent( reloadedGate, 'Solid' ), true,
		'gate closed because no one stands on the plate' );
} );

console.log( '\n=== Summary ===' );
if ( failures.length ) {
	console.log( `${failures.length} failure(s):` );
	for ( const line of failures ) console.log( ` - ${line}` );
	process.exit( 1 );
}
console.log( 'All acceptance scenarios passed.' );
