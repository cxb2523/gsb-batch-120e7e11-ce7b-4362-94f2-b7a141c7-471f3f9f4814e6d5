/**
 * wall - an authored solid tile prop that an explosion can remove.
 *
 * Maps use this for bombable walls: the tile data marks the cell breakable
 * (or the object props do), and the spawn keeps both the tile and the saved
 * object describing the same cell. When a blast clears the tile it also drops
 * the map object so a reload cannot rebuild the wall.
 */

mapper.types.wall = {

	/**
	 * Spawn a solid wall tile for the current cell.
	 *
	 * @param {number} col Tile column.
	 * @param {number} row Tile row.
	 * @param {Object} [props={}] Type-specific settings read from the map object.
	 * @returns {number|null} The new entity ID, or null when spawning is unavailable.
	 */
	spawn: function( col, row, props = {} ) {

		const map = mapper.getCurrentMap();
		if ( !map?.mapData ) return null;

		// Publish the breakable flag onto the tile so blast logic can find it
		// even if the map data was authored without the flag.
		const tile = map.mapData[ row ]?.[ col ];
		if ( Array.isArray( tile ) ) {
			tile[ b8.Tilemap.MAP_COLLISION ] = true;
			if ( props.breakable !== false ) {
				tile[ b8.Tilemap.MAP_DATA ] = {
					...tile[ b8.Tilemap.MAP_DATA ],
					breakable: true,
				};
			}
		}

		// Walls are represented by the map tile itself; a tracking entity keeps
		// the spatial grid and persistence consistent with other props.
		return b8.ECS.create(
			{
				Type: { name: 'wall' },
				Loc: { col, row },
				Solid: {},
			}
		);

	},


	/**
	 * Remove a breakable wall inside an explosion.
	 *
	 * @param {number} id Wall entity ID.
	 * @returns {boolean} True when the wall was removed.
	 */
	bombBreakHandler: function( id ) {

		const loc = b8.ECS.getComponent( id, 'Loc' );

		if ( loc ) {

			// Clear the authored tile so a reload cannot rebuild the wall.
			mapper.helpers.clearTile( loc.col, loc.row );

			mapper.helpers.destroyEntity( id, 'explosion' );

			return true;

		}

		return false;

	},

};
