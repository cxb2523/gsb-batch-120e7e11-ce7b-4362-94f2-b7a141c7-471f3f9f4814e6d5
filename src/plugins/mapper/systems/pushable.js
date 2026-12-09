/**
 * Push and pull systems.
 *
 * Both operations keep three things in sync: the live entity location, the
 * serialized map object (so a map reload respawns the prop where the player
 * last left it), and the pressure plates whose occupancy changed this step.
 */

mapper.systems.tryPushing = ( col, row, dx, dy ) => {

	const hitX = col + dx;
	const hitY = row + dy;

	// Copy the occupant list before moving anything. setLoc splices the live
	// grid cell mid-iteration, which otherwise skips or repeats neighbours.
	const occupants = [ ...b8.ECS.entitiesAt( hitX, hitY ) ];

	// Walk occupants in spawn order so the same object always resolves first
	// when several share a cell.
	for ( const id of occupants ) {

		// If not a solid object, or pushable, skip.
		if ( !b8.ECS.hasComponent( id, 'Solid' ) ) continue;
		if ( !b8.ECS.hasComponent( id, 'Pushable' ) ) continue;

		const loc = b8.ECS.getComponent( id, 'Loc' );
		const newCol = loc.col + dx;
		const newRow = loc.row + dy;

		const blocked =
			!mapper.collision.isWalkable( newCol, newRow ) ||
			b8.ECS.entitiesAt( newCol, newRow ).some( e => b8.ECS.hasComponent( e, 'Solid' ) );

		if ( !blocked ) {
			// Move the pushable thing and persist its new cell.
			mapper.helpers.moveEntity( id, newCol, newRow );

			// Release/trigger plates for both cells before the next frame.
			mapper.systems.pressurePlate();

			b8.Sfx.play( 'fx/action/drag' );

			return false;
		}

		return true;

	}

	return false;

};


mapper.systems.tryPulling = ( col, row, dx, dy, playerId ) => {

	const hitCol = col + dx;
	const hitRow = row + dy;

	// Snapshot occupants for deterministic ordering while entities move.
	const occupants = [ ...b8.ECS.entitiesAt( hitCol, hitRow ) ];

	for ( const id of occupants ) {

		if ( !b8.ECS.hasComponent( id, 'Solid' ) ) continue;
		if ( !b8.ECS.hasComponent( id, 'Pushable' ) ) continue; // now covers pull

		const backCol = col - dx;
		const backRow = row - dy;
		if ( !mapper.collision.isWalkable( backCol, backRow ) ||
			b8.ECS.entitiesAt( backCol, backRow ).some( e => b8.ECS.hasComponent( e, 'Solid' ) ) ) {
			return false;
		}

		// Move target into player's tile, move player back. Both cells persist
		// through the same helper so map reloads stay in sync.
		mapper.helpers.moveEntity( id, col, row );
		mapper.helpers.moveEntity( playerId, backCol, backRow );

		mapper.systems.pressurePlate();

		mapper.setPlayerWalkAnimation( playerId, dx, dy );

		b8.Sfx.play( 'fx/action/drag' );

		return true;

	}

	return false;

};
