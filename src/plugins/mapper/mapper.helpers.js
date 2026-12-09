mapper.helpers = {

	/**
	 * Capitalize the first letter of each word in a string.
	 *
	 * @param {string} str Input string
	 * @returns {string} Capitalized string
	 */
	capitalizeWords: ( str ) => {

		return str.replace( /\b\p{L}/gu, c => c.toUpperCase() )

	},


	/**
	 * Process chat text, replacing tokens with dynamic values.
	 *
	 * @param {string} str Input string
	 * @returns {string} Processed string
	 */
	processChatText: ( str ) => {

		// Replace [levelName] with the actual level name.
		str = str.replace( /\[levelName\]/g, b8.data.levelName ?? 'Unknown' );

		// Replace [playerName] with the actual player name.
		str = str.replace( /\[playerName\]/g, b8.data.playerName ?? 'Player' );

		// Replace [totalCoins] with the actual total coins value.
		str = str.replace( /\[totalCoins\]/g, b8.data.totalCoins ?? '0' );

		return str;

	},


	/**
	 * Get all map objects of a given type.
	 *
	 * @param {string} type The object type to search for.
	 * @returns {Object[]} Array of matching objects.
	 */
	getObjectsByType: ( type ) => {

		const objects = [];

		for ( let l = 0; l < mapper.maps.length; l++ ) {
			const map = mapper.maps[ l ];
			for ( const obj of map.objects ) {
				// Support type prefixes, e.g., "door" matches "doorway", "doorLarge", etc.
				if ( obj.type.startsWith( type ) ) objects.push( obj );
			}
		}

		return objects;

	},


	/**
	 * Check whether a map tile is brittle enough for an explosion to remove it.
	 * Maps mark these cells with data flags so ordinary stone stays intact.
	 *
	 * @param {number} col Tile column.
	 * @param {number} row Tile row.
	 * @returns {boolean} True if the tile should be cleared by a blast.
	 */
	isBreakableTile: ( col, row ) => {

		const map = mapper.getCurrentMap();
		const tile = map?.mapData?.[ row ]?.[ col ];
		if ( !Array.isArray( tile ) ) return false;

		const data = tile[ b8.Tilemap.MAP_DATA ];
		if ( !data || typeof data !== 'object' ) return false;

		return !!( data.breakable || data.destroyable || data.flammable );

	},


	/**
	 * Replace a map tile with plain floor and keep the authored map array in
	 * sync, so a later reload of this map cannot restore the removed wall.
	 *
	 * @param {number} col Tile column.
	 * @param {number} row Tile row.
	 * @returns {void}
	 */
	clearTile: ( col, row ) => {

		const map = mapper.getCurrentMap();
		if ( !map?.mapData ) return;

		if ( !Array.isArray( map.mapData[ row ]?.[ col ] ) ) return;

		b8.Tilemap.setTile( map.mapData, col, row, b8.Tilemap.getDefaultTile() );

	},


	/**
	 * Record the map object an entity was spawned from so later play can keep
	 * the serialized map state in sync with the live entity.
	 *
	 * Without this link a pushed crate respawns at its original cell and a
	 * collected pickup reappears whenever the map is reloaded by a portal.
	 *
	 * @param {number} entityId The spawned entity.
	 * @param {Object|null} obj The map object that produced it, if any.
	 * @returns {void}
	 */
	linkMapObject: ( entityId, obj ) => {

		if ( !obj ) return;

		b8.ECS.addComponent(
			entityId,
			'MapObject',
			{
				obj,
				mapId: obj.mapId ?? mapper.currentMapId,
			}
		);

	},


	/**
	 * Move an entity and persist its cell into the map object it was spawned
	 * from, so a map reload after a level change respawns it where it is now.
	 *
	 * @param {number} entityId Entity to move; ignored if it has no Loc.
	 * @param {number} col Destination tile column.
	 * @param {number} row Destination tile row.
	 * @returns {void}
	 */
	moveEntity: ( entityId, col, row ) => {

		b8.ECS.setLoc( entityId, col, row );

		const linked = b8.ECS.getComponent( entityId, 'MapObject' );
		if ( !linked || !linked.obj ) return;

		linked.obj.x = col;
		linked.obj.y = row;

	},


	/**
	 * Permanently remove an entity, its map object, and any attached transient
	 * effects in one step. Used when fire destroys a prop or an object is
	 * collected, so nothing respawns on the next map entry.
	 *
	 * @param {number} entityId Entity to destroy.
	 * @param {string} [reason] Destruction reason recorded for diagnostics.
	 * @returns {boolean} True if the entity was removed.
	 */
	destroyEntity: ( entityId, reason = 'destroyed' ) => {

		if ( !b8.ECS.getComponent( entityId, 'Type' ) ) return false;

		const linked = b8.ECS.getComponent( entityId, 'MapObject' );
		if ( linked && linked.obj ) {

			const map = mapper.maps[ linked.mapId ];
			if ( map?.objects ) {
				const index = map.objects.indexOf( linked.obj );
				if ( index !== -1 ) map.objects.splice( index, 1 );
			}

			// Clear markers left behind by other types on the same map object.
			linked.obj.destroyed = true;

		}

		b8.ECS.removeEntity( entityId );

		return true;

	},


	/**
	 * Find the map object that owns a given entity, if it was spawned from one.
	 *
	 * @param {number} entityId Entity to inspect.
	 * @returns {Object|null} The linked map object or null.
	 */
	getMapObjectForEntity: ( entityId ) => {

		return b8.ECS.getComponent( entityId, 'MapObject' )?.obj ?? null;

	},


	/**
	 * Find all active entity IDs in the current map that expose a matching
	 * trigger target name.
	 *
	 * Different entity types can store their name in different components. This
	 * helper gives switches one place to look up a target without needing to know
	 * how each target type stores its identity.
	 *
	 * @param {string} targetName The named target to search for.
	 * @returns {number[]} Matching active entity IDs.
	 */
	findNamedEntitiesInCurrentMap: ( targetName ) => {

		if ( !targetName ) {
			return [];
		}

		const matches = [];

		for ( const entityId of b8.ECS.getAllEntities() ) {

			const portal = b8.ECS.getComponent( entityId, 'Portal' );
			if ( portal?.name === targetName ) {
				matches.push( entityId );
				continue;
			}

			const triggerTarget = b8.ECS.getComponent( entityId, 'TriggerTarget' );
			if ( triggerTarget?.name === targetName ) {
				matches.push( entityId );
			}

		}

		return matches;

	},


	/**
	 * Apply a switch action to a named target entity.
	 *
	 * Hold switches pass `isActive` so targets can react to both press and
	 * release. Toggle switches only call this on the trigger edge.
	 *
	 * @param {number} targetId The entity to affect.
	 * @param {string} action The requested switch action.
	 * @param {boolean} isActive Whether the switch is currently active.
	 * @returns {void}
	 */
	applySwitchActionToEntity: ( targetId, action, isActive = true ) => {

		const type = b8.ECS.getComponent( targetId, 'Type' );
		if ( !type ) return;

		switch ( action ) {

			case 'open':
				// A persisted doorOpen object spawns as type door with an open
				// sprite. Treated as a hold target, it must follow the switch
				// state on reload instead of staying open from the last visit.
				if ( type.name === 'door' ) {
					if ( isActive ) {
						// Only reconstruct open state when the door is actually
						// closed. Calling openDoor on an already open door is a
						// no-op, so this cannot fight a persisted doorOpen type.
						if ( b8.ECS.hasComponent( targetId, 'Solid' ) ) {
							mapper.types.door.openDoor( targetId );
						}
					} else if ( !b8.ECS.hasComponent( targetId, 'Solid' ) ) {
						mapper.types.door.closeDoor( targetId );
					}
				}
				break;

			case 'toggle':
				if ( type.name === 'door' ) {
					if ( b8.ECS.hasComponent( targetId, 'Solid' ) ) {
						mapper.types.door.openDoor( targetId );
					} else {
						mapper.types.door.closeDoor( targetId );
					}
				}
				if ( type.name === 'fire' ) {
					const fire = b8.ECS.getComponent( targetId, 'Fire' );
					mapper.helpers.setFireActive( targetId, fire?.active === false );
				}
				break;

			case 'ignite':
				if ( type.name === 'fire' ) {
					mapper.helpers.setFireActive( targetId, isActive );
				}
				break;

			case 'extinguish':
				if ( type.name === 'fire' ) {
					mapper.helpers.setFireActive( targetId, !isActive );
				}
				break;

		}

		},


	/**
	 * Turn a fire on or off while preserving its entity and target name.
	 *
	 * @param {number} fireId The fire entity to update.
	 * @param {boolean} isActive Whether the fire should burn.
	 * @returns {void}
	 */
	setFireActive: ( fireId, isActive ) => {

		const fire = b8.ECS.getComponent( fireId, 'Fire' );
		const sprite = b8.ECS.getComponent( fireId, 'Sprite' );
		if ( !fire || !sprite ) return;

		// Treat maps created before fire switch support as initially lit.
		if ( fire.active === undefined ) fire.active = true;
		if ( fire.initialDuration === undefined ) fire.initialDuration = fire.duration;
		if ( fire.active === isActive ) return;

		fire.active = isActive;
		sprite.visible = isActive;

		if ( isActive ) {
			fire.duration = fire.initialDuration;
			sprite.startTime = b8.Core.getNow();
		}

	},


	/**
	 * Apply a switch action to every active entity with the requested name.
	 *
	 * @param {string} targetName The named target to affect.
	 * @param {string} action The requested switch action.
	 * @param {boolean} isActive Whether the switch is currently active.
	 * @returns {void}
	 */
	applySwitchActionByName: ( targetName, action, isActive = true ) => {

		const ids = mapper.helpers.findNamedEntitiesInCurrentMap( targetName );

		ids.forEach(
			( targetId ) => {
				mapper.helpers.applySwitchActionToEntity( targetId, action, isActive );
			}
		);

	},

}
