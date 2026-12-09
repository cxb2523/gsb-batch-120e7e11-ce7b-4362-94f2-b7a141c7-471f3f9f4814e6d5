/** @file Dungeon mapper state consistency: pushes, plates, blasts, portals, reloads. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from '../verify/harness.mjs';
import { transitMapData, mechanismMapData, TILES } from '../verify/dungeon-map.mjs';

/** Boot an engine and expose helpers shared by each test. */
function setup() {
	const engine = loadEngine();
	const { b8, mapper } = engine;

	const key = ( type, value ) => engine.window.dispatchEvent(
		Object.assign( new Event( type, { cancelable: true } ), { key: value } )
	);
	const move = ( value, dt = 0.2 ) => {
		key( 'keydown', value );
		engine.advance( dt * 1000 );
		mapper.sceneGame.update( dt );
		key( 'keyup', value );
	};
	const frame = ( dt = 0.1 ) => {
		engine.advance( dt * 1000 );
		mapper.update( dt );
	};
	const loc = id => {
		const l = b8.ECS.getComponent( id, 'Loc' );
		return { col: l.col, row: l.row };
	};
	const byType = name => [ ...b8.ECS.getAllEntities() ].filter(
		id => b8.ECS.getComponent( id, 'Type' )?.name === name
	);

	return { ...engine, b8, mapper, key, move, frame, loc, byType };
}

/** Walk the player onto the portal cell and let one update resolve it. */
function enterPortal( ctx, fromCol, fromRow, direction ) {
	const { b8, mapper, key, advance } = ctx;
	b8.ECS.setLoc( mapper.player, fromCol, fromRow );
	key( 'keydown', direction );
	advance( 200 );
	mapper.sceneGame.update( 0.2 );
	key( 'keyup', direction );
}

test( 'pushing persists the crate into the map object and its new cell', () => {
	const ctx = setup();
	const { b8, mapper, move } = ctx;
	mapper.load( mechanismMapData() );

	const crate = ctx.byType( 'crate' ).find( id => ctx.loc( id ).col === 3 && ctx.loc( id ).row === 2 );
	b8.ECS.setLoc( mapper.player, 2, 2 );
	move( 'ArrowRight' );

	// Player pushes the crate one cell right, then walks into the vacated cell.
	assert.equal( b8.ECS.getComponent( crate, 'Loc' ).col, 4 );
	const linked = b8.ECS.getComponent( crate, 'MapObject' );
	assert.equal( linked.obj.x, 4, 'saved map object moved with the crate' );

	// A reload must respawn the crate at its new cell, not its authored one.
	mapper.setCurrentMap( 0, true );
	const respawned = ctx.byType( 'crate' ).filter( id => ctx.loc( id ).col === 4 && ctx.loc( id ).row === 2 );
	assert.equal( respawned.length, 1, 'crate respawns at the pushed cell' );
	assert.equal( ctx.byType( 'crate' ).filter( id => ctx.loc( id ).col === 3 && ctx.loc( id ).row === 2 && id === crate ).length, 0 );
} );

test( 'pressure plate releases and retriggers in the same frame', () => {
	const ctx = setup();
	const { b8, mapper } = ctx;
	mapper.load( mechanismMapData() );

	const plate = b8.ECS.query( 'PressurePlate' )[ 0 ];
	const trigger = b8.ECS.getComponent( plate, 'TriggerTarget' );
	const gate = ctx.byType( 'door' ).find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );
	const crate = ctx.byType( 'crate' ).find( id => ctx.loc( id ).col === 3 && ctx.loc( id ).row === 2 );

	mapper.helpers.moveEntity( crate, 4, 2 );
	mapper.systems.pressurePlate();
	assert.equal( trigger.active, true );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), false );

	mapper.helpers.moveEntity( crate, 5, 2 );
	mapper.systems.pressurePlate();
	assert.equal( trigger.active, false, 'released immediately' );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), true, 'gate closed' );

	mapper.helpers.moveEntity( crate, 4, 2 );
	mapper.systems.pressurePlate();
	assert.equal( trigger.active, true, 'retriggered' );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), false );
} );

test( 'a bomb removes a wooden door, crate, and breakable wall in one frame', () => {
	const ctx = setup();
	const { b8, mapper, frame } = ctx;
	mapper.load( mechanismMapData() );

	const bombId = b8.ECS.query( 'Bomb' )[ 0 ];
	const map = mapper.maps[ 0 ];
	const wallCol = 6, wallRow = 5;

	b8.ECS.getComponent( bombId, 'Bomb' ).fuseTime = 0.01;
	frame( 0.1 );

	assert.equal( b8.ECS.getComponent( bombId, 'Type' ), undefined, 'bomb removed' );
	assert.equal( ctx.byType( 'crate' ).some( id => ctx.loc( id ).col === 7 && ctx.loc( id ).row === 6 ), false );
	assert.equal( ctx.byType( 'wall' ).some( id => id !== bombId && ctx.loc( id ).col === wallCol && ctx.loc( id ).row === wallRow ), false );
	assert.equal( map.mapData[ wallRow ][ wallCol ][ 0 ], 0, 'breakable wall tile cleared' );

	// Reload: nothing destroyed may come back.
	mapper.setCurrentMap( 0, true );
	assert.equal( map.mapData[ wallRow ][ wallCol ][ 0 ], 0, 'wall stays cleared' );
	assert.equal( map.objects.filter( o => o.props?.name === 'woodDoor' ).length, 0, 'door object removed' );
	assert.equal( ctx.byType( 'crate' ).some( id => ctx.loc( id ).col === 7 && ctx.loc( id ).row === 6 ), false, 'crate stays gone' );
} );

test( 'portal lands the player on the destination entrance and keeps last position', () => {
	const ctx = setup();
	const { b8, mapper } = ctx;
	mapper.load( transitMapData() );
	const dest = mapper.helpers.getObjectsByType( 'door' ).find( d => d.props.name === 'L1Enter' );

	enterPortal( ctx, 2, 3, 'ArrowUp' );

	assert.equal( mapper.currentMapId, dest.mapId );
	const landed = ctx.loc( mapper.player );
	assert.equal( landed.col, dest.x );
	assert.equal( landed.row, dest.y );
	assert.equal( mapper.lastPosition.col, dest.x );
	assert.equal( mapper.lastPosition.row, dest.y );
	assert.equal( mapper.lastPosition.map, dest.mapId );
} );

test( '200 portal rounds keep entity and timer counts identical', () => {
	const ctx = setup();
	const { b8, mapper } = ctx;
	mapper.load( transitMapData() );

	const snapshot = () => JSON.stringify(
		[ ...b8.ECS.getAllEntities() ].reduce( ( all, id ) => {
			const name = b8.ECS.getComponent( id, 'Type' )?.name ?? '(untyped)';
			all[ name ] = ( all[ name ] ?? 0 ) + 1;
			return all;
		}, {} )
	);
	const timers = () => JSON.stringify( {
		timeouts: ctx.timeouts.size,
		intervals: ctx.intervals.size,
		frames: ctx.frames.size,
	} );

	const first = snapshot();
	const firstTimers = timers();

	b8.ECS.setLoc( mapper.player, 3, 2 );
	for ( let round = 0; round < 200; round++ ) {
		enterPortal( ctx, 3, 2, 'ArrowLeft' );
		enterPortal( ctx, 3, 2, 'ArrowLeft' );
		const back = ctx.loc( mapper.player );
		assert.equal( back.col, 3 );
		assert.equal( back.row, 2 );
		assert.equal( snapshot(), first, `round ${round + 1} entity counts match` );
		assert.equal( timers(), firstTimers, `round ${round + 1} timer counts match` );
	}
} );

test( 'pushing a player onto and off a plate updates the gate in the same update', () => {
	const ctx = setup();
	const { b8, mapper } = ctx;
	const map = {
		version: 2, screenWidth: 10, screenHeight: 6, screenCountX: 1, screenCountY: 1,
		tiles: TILES, settings: { gameName: 'Plate Walk' },
		levels: [ {
			mapData: [
				'##########',
				'#........#',
				'#........#',
				'#........#',
				'#........#',
				'##########',
			],
			objects: [
				{ type: 'start', x: 4, y: 2, props: {} },
				{ type: 'switchHold', x: 6, y: 2, props: { name: 'plate', target: 'gate', action: 'open' } },
				{ type: 'door', x: 8, y: 4, props: { name: 'gate', icon: 219 } },
			],
		} ],
	};
	mapper.load( map );

	const plate = b8.ECS.query( 'PressurePlate' )[ 0 ];
	const gate = [ ...b8.ECS.getAllEntities() ].find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );

	b8.ECS.setLoc( mapper.player, 6, 2 );
	mapper.sceneGame.update( 0.2 );
	assert.equal( b8.ECS.getComponent( plate, 'TriggerTarget' ).active, true );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), false );

	b8.ECS.setLoc( mapper.player, 5, 2 );
	mapper.sceneGame.update( 0.2 );
	assert.equal( b8.ECS.getComponent( plate, 'TriggerTarget' ).active, false );
	assert.equal( b8.ECS.hasComponent( gate, 'Solid' ), true );
} );

test( 'several pushables in one cell move in order without overlapping', () => {
	const ctx = setup();
	const { b8, mapper, move } = ctx;
	mapper.load( mechanismMapData() );

	const ids = b8.ECS.entitiesAt( 2, 5 ).filter( id => b8.ECS.getComponent( id, 'Type' )?.name === 'crate' );
	assert.equal( ids.length, 2 );

	b8.ECS.setLoc( mapper.player, 1, 5 );
	move( 'ArrowRight' );
	const first = ids.map( ctx.loc );
	assert.equal( first.filter( l => l.col === 3 ).length, 1 );
	assert.equal( first.filter( l => l.col === 2 ).length, 1 );

	mapper.sceneGame.moveDelay = 0;
	move( 'ArrowRight' );
	const cells = ids.map( ctx.loc ).map( l => `${l.col},${l.row}` );
	assert.equal( new Set( cells ).size, 2, 'no two crates share a cell after pushes' );
} );

test( 'one thousand plate settlements stay well under 5ms each', () => {
	const ctx = setup();
	const { b8, mapper } = ctx;
	mapper.load( mechanismMapData() );

	const crate = ctx.byType( 'crate' ).find( id => ctx.loc( id ).col === 3 && ctx.loc( id ).row === 2 );
	let worst = 0;
	for ( let i = 0; i < 1000; i++ ) {
		mapper.helpers.moveEntity( crate, i % 2 === 0 ? 4 : 6, 2 );
		const start = process.hrtime.bigint();
		mapper.systems.pressurePlate();
		const end = process.hrtime.bigint();
		worst = Math.max( worst, Number( end - start ) / 1e6 );
	}
	assert.ok( worst < 5, `worst settlement was ${worst.toFixed( 3 )}ms` );
} );
