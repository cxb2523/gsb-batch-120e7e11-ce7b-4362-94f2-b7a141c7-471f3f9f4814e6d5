/**
 * Portal system
 *
 */

/**
 * Check for portal at given location.
 * If found, handle teleportation.
 *
 * @param {number} col - The column to check.
 * @param {number} row - The row to check.
 * @returns {boolean} True if a portal was handled, false otherwise.
 */
mapper.systems.tryPortal = function( col, row ) {

	const ids = b8.ECS.entitiesAt( col, row );

	if ( !ids ) return false;

	// Only a portal-bearing occupant may teleport. Iterate deterministically and
	// stop at the first one that actually resolves to a destination.
	for ( const entityId of [ ...ids ] ) {

		const portal = b8.ECS.getComponent( entityId, 'Portal' );
		if ( !portal ) continue;

		if ( mapper.systems.handlePortal( portal ) ) return true;

	}

	return false;

};


/**
 * Handle portal teleportation.
 *
 * The destination doorway is looked up in the load-time index, the target map
 * is rebuilt with its persisted object state, and the player is placed on the
 * doorway cell. Landing on the doorway means the next move leaves the portal
 * instead of re-triggering it, which prevents portal ping-pong.
 *
 * @param {Object} portal - The portal component.
 * @returns {boolean} True if a portal transition happened, false otherwise.
 */
mapper.systems.handlePortal = function( portal ) {

	if ( !portal ) return false;
	if ( !portal.target ) return false;

	// Find the destination doorway by its stable saved name.
	const targetDoorway = mapper.findDoorwayByName( portal.target );
	if ( !targetDoorway ) return false;

	// Rebuild the destination map with its persisted state before placing the
	// player, so entity locations match the map we are arriving on.
	mapper.setCurrentMap( targetDoorway.mapId );

	// Land on the doorway's own cell.
	mapper.helpers.moveEntity( mapper.player, targetDoorway.x, targetDoorway.y );

	// Remember the doorway so Continue can resume at the same entrance.
	mapper.lastPosition = {
		col: targetDoorway.x,
		row: targetDoorway.y,
		map: targetDoorway.mapId,
	};

	// A portal arrival must not leave stale key presses or movement delay
	// behind that could immediately re-trigger the same portal.
	mapper.sceneGame.moveDelay = mapper.CONFIG.moveDelay;

	// Settle every plate after the map is rebuilt, before input resumes. This
	// releases hold-controlled gates whose persisted open state came from a
	// crate that is no longer there (the plate system re-applies the action).
	mapper.systems.pressurePlate();

	// Tell the movement code that the player's cell was set here. Without this
	// the same-frame move write would drag the character back to the source.
	mapper.isPortalPending = true;

	return true;

};
