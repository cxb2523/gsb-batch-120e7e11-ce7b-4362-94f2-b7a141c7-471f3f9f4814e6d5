/**
 * Two-level dungeon fixture for the mapper acceptance scenarios.
 *
 * Level 0 and level 1 each have a stairway portal (source) and a destination
 * doorway. The entrances sit next to the exits, so a full round trip is two
 * tile moves with two portal transitions.
 */
export const TILES = {
	'#': { t: 330, fg: 7, bg: 0, coll: true },
	'.': { t: 0, fg: 1, bg: 0, coll: false },
};

const WIDTH = 12;
const HEIGHT = 8;

function floorWithWalls() {
	const rows = [];
	for ( let y = 0; y < HEIGHT; y++ ) {
		rows.push(
			y === 0 || y === HEIGHT - 1
				? '#'.repeat( WIDTH )
				: '#' + '.'.repeat( WIDTH - 2 ) + '#'
		);
	}
	return rows;
}

/** The round-trip level pair used for the 200-round stability test. */
export function transitMapData() {
	const rows = floorWithWalls();
	return {
		version: 2,
		screenWidth: WIDTH,
		screenHeight: HEIGHT,
		screenCountX: 1,
		screenCountY: 1,
		tiles: TILES,
		settings: { gameName: 'Dungeon Verify', character: '6', characterColor: '10' },
		levels: [
			{
				mapData: rows,
				objects: [
					// Arrival doorway from level 1, and the exit stairs beside it.
					{ type: 'door', x: 3, y: 2, props: { name: 'L0Enter', icon: 216 } },
					{ type: 'doorStairs', x: 2, y: 2, props: { name: 'L0Exit', leadsTo: 'L1Enter' } },
					{ type: 'start', x: 4, y: 1, props: {} },
					// Extra props so each round rebuilds a realistic floor. Their
					// authored cells are stable, so counts must not drift.
					{ type: 'crate', x: 5, y: 4, props: {} },
					{ type: 'crate', x: 6, y: 5, props: {} },
					{ type: 'bomb', x: 8, y: 4, props: {} },
					{ type: 'switchHold', x: 6, y: 3, props: { name: 'l0plate', target: '', action: 'open' } },
				],
			},
			{
				mapData: rows,
				objects: [
					{ type: 'door', x: 3, y: 2, props: { name: 'L1Enter', icon: 216 } },
					{ type: 'doorStairs', x: 2, y: 2, props: { name: 'L1Exit', leadsTo: 'L0Enter' } },
					{ type: 'crate', x: 5, y: 4, props: {} },
					{ type: 'bomb', x: 8, y: 4, props: {} },
				],
			},
		],
	};
}

/** A single level exercising pushes, plates, fuses, and burning props. */
export function mechanismMapData() {
	const rows = floorWithWalls();
	return {
		version: 2,
		screenWidth: WIDTH,
		screenHeight: HEIGHT,
		screenCountX: 1,
		screenCountY: 1,
		tiles: TILES,
		settings: { gameName: 'Dungeon Mechanisms', character: '6', characterColor: '10' },
		levels: [
			{
				mapData: rows,
				objects: [
					{ type: 'start', x: 2, y: 2, props: {} },
					{ type: 'crate', x: 3, y: 2, props: {} },
					{ type: 'switchHold', x: 4, y: 2, props: { name: 'plate', target: 'gate', action: 'open' } },
					// A gate door far away that the plate opens and releases.
					{ type: 'door', x: 9, y: 6, props: { name: 'gate', icon: 219 } },
					// Two crates sharing a cell for the deterministic push test.
					{ type: 'crate', x: 2, y: 5, props: { fg: 10 } },
					{ type: 'crate', x: 2, y: 5, props: { fg: 12 } },
					// A bomb and a flammable crate-wall next to it.
					{ type: 'bomb', x: 6, y: 6, props: { radius: 1 } },
					{ type: 'crate', x: 7, y: 6, props: {} },
					{ type: 'door', x: 7, y: 5, props: { name: 'woodDoor', icon: 221 } },
					// An authored breakable wall tile inside the same blast.
					{ type: 'wall', x: 6, y: 5, props: { breakable: true } },
				],
			},
		],
	};
}
