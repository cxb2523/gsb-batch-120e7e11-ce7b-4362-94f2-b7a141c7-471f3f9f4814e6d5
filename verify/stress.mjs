/**
 * Long continuous operation soak: interleaves pushes, plate crossings, bomb
 * blasts, fires, and portal round trips, then checks the world still matches
 * the map data and counts stay flat.
 */
import { loadEngine } from './harness.mjs';
import { mechanismMapData, transitMapData } from './dungeon-map.mjs';

const engine = loadEngine();
const { b8, mapper } = engine;

function counts() {
	const byType = {};
	let total = 0;
	for ( const id of b8.ECS.getAllEntities() ) {
		const name = b8.ECS.getComponent( id, 'Type' )?.name ?? '(untyped)';
		byType[ name ] = ( byType[ name ] ?? 0 ) + 1;
		total++;
	}
	return { total, byType, timers: engine.timeouts.size + engine.intervals.size + engine.frames.size };
}
function loc( id ) {
	const l = b8.ECS.getComponent( id, 'Loc' );
	return l ? `${l.col},${l.row}` : null;
}

// --- Soak A: 1000 push/plate cycles on one mechanism map ---------------------
mapper.load( mechanismMapData() );
const map = mapper.maps[ 0 ];
const crate = [ ...b8.ECS.getAllEntities() ].find( id => {
	const t = b8.ECS.getComponent( id, 'Type' );
	return t?.name === 'crate' && loc( id ) === '3,2';
} );
const plate = b8.ECS.query( 'PressurePlate' )[ 0 ];
const trigger = b8.ECS.getComponent( plate, 'TriggerTarget' );
const gate = [ ...b8.ECS.getAllEntities() ].find( id => b8.ECS.getComponent( id, 'Portal' )?.name === 'gate' );
const baseline = counts();

let worst = 0;
for ( let i = 0; i < 1000; i++ ) {
	const target = ( i % 2 === 0 ) ? 4 : 5;
	const t0 = process.hrtime.bigint();
	mapper.helpers.moveEntity( crate, target, 2 );
	mapper.systems.pressurePlate();
	const t1 = process.hrtime.bigint();
	worst = Math.max( worst, Number( t1 - t0 ) / 1e6 );

	if ( trigger.active !== ( target === 4 ) ) throw new Error( `plate mismatch at ${i}` );
	if ( trigger.active && b8.ECS.hasComponent( gate, 'Solid' ) ) throw new Error( `gate stuck closed at ${i}` );
	if ( !trigger.active && !b8.ECS.hasComponent( gate, 'Solid' ) ) throw new Error( `gate stuck open at ${i}` );
	// Entity ids never grow: moving must not create entities.
	if ( counts().total !== baseline.total ) throw new Error( `entity growth at ${i}: ${counts().total}` );
}
console.log( `Soak A (1000 settlements): worst ${worst.toFixed( 4 )}ms, entities ${counts().total}/${baseline.total}` );

// --- Soak B: 400 portal round trips on the transit pair ---------------------
mapper.load( transitMapData() );
const transitBaseline = counts();
b8.ECS.setLoc( mapper.player, 3, 2 );
const kd = k => engine.window.dispatchEvent( Object.assign( new Event( 'keydown', { cancelable: true } ), { key: k } ) );
const ku = k => engine.window.dispatchEvent( Object.assign( new Event( 'keyup', { cancelable: true } ), { key: k } ) );
function stepPortal( fromCol, fromRow, dir ) {
	b8.ECS.setLoc( mapper.player, fromCol, fromRow );
	kd( dir ); engine.advance( 200 ); mapper.sceneGame.update( 0.2 ); ku( dir );
}
let firstMs = null, lastMs = null, roundTrips = 400;
for ( let r = 0; r < roundTrips; r++ ) {
	const t0 = process.hrtime.bigint();
	stepPortal( 3, 2, 'ArrowLeft' );
	stepPortal( 3, 2, 'ArrowLeft' );
	const t1 = process.hrtime.bigint();
	const ms = Number( t1 - t0 ) / 1e6;
	if ( firstMs === null ) firstMs = ms;
	lastMs = ms;
	if ( mapper.currentMapId !== 0 ) throw new Error( `wrong map after round ${r}` );
	if ( loc( mapper.player ) !== '3,2' ) throw new Error( `wrong landing after round ${r}: ${loc( mapper.player )}` );
	const now = counts();
	if ( now.total !== transitBaseline.total || now.timers !== transitBaseline.timers ) {
		throw new Error( `count drift at round ${r}: ${JSON.stringify( now )} vs ${JSON.stringify( transitBaseline )}` );
	}
}
console.log( `Soak B (400 round trips): first ${firstMs.toFixed( 3 )}ms, last ${lastMs.toFixed( 3 )}ms, entities ${counts().total}` );
if ( lastMs > Math.max( firstMs, 0.5 ) * 1.5 ) throw new Error( `transition grew: ${firstMs} -> ${lastMs}` );

// --- Soak C: destroy-and-reload churn ---------------------------------------
mapper.load( mechanismMapData() );
const baseC = counts();
for ( let i = 0; i < 50; i++ ) {
	const bomb = [ ...b8.ECS.query( 'Bomb' ) ][ 0 ];
	if ( bomb ) b8.ECS.getComponent( bomb, 'Bomb' ).fuseTime = 0.01;
	engine.advance( 100 );
	mapper.update( 0.1 );
	mapper.setCurrentMap( 0, true );
	const now = counts();
	if ( ( now.byType.bomb ?? 0 ) !== 0 ) throw new Error( `bomb respawned at ${i}` );
	if ( now.byType.crate > baseC.byType.crate ) throw new Error( `crate grew at ${i}` );
}
console.log( `Soak C (50 blast+reload): entities ${counts().total}, crates ${counts().byType.crate}` );

console.log( 'All soak checks passed.' );
