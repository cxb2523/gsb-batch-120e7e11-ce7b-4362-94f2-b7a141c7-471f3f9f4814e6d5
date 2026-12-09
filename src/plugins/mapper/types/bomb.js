mapper.types.bomb = {

	color: 8,
	flickerColor: 15,

	/**
	 * Spawn a solid, pushable bomb with an unlit fuse and configurable radius.
	 *
	 * @param {number} col Tile column.
	 * @param {number} row Tile row.
	 * @param {Object} [props={}] Type-specific settings read from the map object.
	 * @returns {number} The new entity ID.
	 */
	spawn: function( col, row, props = {} ) {

		return b8.ECS.create(
			{
				Type: { name: 'bomb' },
				Loc: { col, row },
				Sprite: {
					tile: 283,
					fg: mapper.types.bomb.color,
					bg: 0,
					depth: 10
				},
				Solid: {},
				Pushable: {},
				Action: {
					ButtonB: 'pull',
					ButtonA: 'ignite'
				},
				Bomb: {
					// false means unlit; a number stores seconds remaining.
					fuseTime: false,
					radius: parseInt( props.radius ) || 1,
					damage: 2,
				},
			}
		);

	},


	/**
	 * Handle bomb explosion.
	 *
	 * The explosion resolves synchronously: every destructible prop in the blast
	 * is removed and its map object deleted in the same call that creates the
	 * fire, so a map reload can never bring a destroyed wall or crate back.
	 *
	 * @param {number} bombId - The entity ID of the bomb.
	 * @returns {void} Resolves before the caller removes the bomb entity.
	 */
	explode: function( bombId ) {

		const bombLoc = b8.ECS.getComponent( bombId, 'Loc' );
		const bombComp = b8.ECS.getComponent( bombId, 'Bomb' );

		if ( !bombLoc || !bombComp ) return;

		const radius = bombComp.radius;

		for ( let dx = -radius; dx <= radius; dx++ ) {
			for ( let dy = -radius; dy <= radius; dy++ ) {

				const row = bombLoc.row + dy;
				const col = bombLoc.col + dx;

				// Every occupant in the blast resolves first. Types with a
				// bombBreakHandler decide for themselves whether they survive;
				// anything merely Flammable is consumed by the fireball.
				for ( const occupant of [ ...b8.ECS.entitiesAt( col, row ) ] ) {
					if ( occupant === bombId ) continue;

					const type = b8.ECS.getComponent( occupant, 'Type' );
					const handler = type ? mapper.types[ type.name ] : null;

					if ( handler?.bombBreakHandler ) {
						handler.bombBreakHandler( occupant, bombId );
						continue;
					}

					// Unhandled flammables (crates authored without a handler, or
					// future flammable props) are destroyed with their map object.
					if ( b8.ECS.hasComponent( occupant, 'Flammable' ) ) {
						mapper.helpers.destroyEntity( occupant, 'explosion' );
					}
				}

				// Breakable authored walls become floor and must not rebuild on
				// reload; ordinary stone simply stops the blast.
				if ( !mapper.collision.isWalkable( col, row ) ) {
					if ( mapper.helpers.isBreakableTile( col, row ) ) {
						mapper.helpers.clearTile( col, row );
						mapper.types.fire.spawn( col, row );
					}
					continue;
				}

				// Destructible props vanish together with the explosion frame.
				mapper.types.fire.spawn( col, row );

			}
		}

	},



	/**
	 * Start a short fuse when an unlit bomb catches fire.
	 *
	 * @param {number} id Bomb entity ID.
	 * @returns {void}
	 */
	burnHandler: function( id ) {

		const bomb = b8.ECS.getComponent( id, 'Bomb' );

		if ( bomb.fuseTime !== false ) return;

		// Fire-lit bombs use a shorter fuse than manually ignited bombs.
		bomb.fuseTime = 2;

	},

};
