/**
 * Advance bomb fuses and resolve explosions in the current frame.
 *
 * @param {number} dt - Seconds elapsed since the previous frame.
 * @returns {void} Runs synchronously; destruction is complete before returning.
 */
mapper.systems.bomb = function( dt ) {

	const bombs = b8.ECS.query( 'Bomb' );

	const color = mapper.types.bomb.color;
	const flickerColor = mapper.types.bomb.flickerColor;

	for ( const id of bombs ) {

		const bomb = b8.ECS.getComponent( id, 'Bomb' );

		// Another system may already have removed the bomb this frame.
		if ( !bomb ) continue;

		// Skip if fuse not ignited.
		if ( bomb.fuseTime === false ) continue;

		// Decrease the fuse by the elapsed frame time.
		bomb.fuseTime -= dt;

		// Make bomb flicker as fuse gets shorter.
		const sprite = b8.ECS.getComponent( id, 'Sprite' );
		if ( bomb.fuseTime > 5 ) {
			sprite.fg = color;
		} else if ( bomb.fuseTime > 2.5 ) {
			sprite.fg = ( Math.floor( bomb.fuseTime * 2 ) % 2 === 0 ) ? color : flickerColor;
		} else if ( bomb.fuseTime > 1 ) {
			sprite.fg = ( Math.floor( bomb.fuseTime * 4 ) % 2 === 0 ) ? color : flickerColor;
		} else if ( bomb.fuseTime > 0 ) {
			sprite.fg = ( Math.floor( bomb.fuseTime * 10 ) % 2 === 0 ) ? color : flickerColor;
		}

		// Explode bomb when fuse reaches zero.
		if ( bomb.fuseTime <= 0 ) {

			const bombLoc = { col: 0, row: 0 };
			const loc = b8.ECS.getComponent( id, 'Loc' );
			if ( loc ) {
				bombLoc.col = loc.col;
				bombLoc.row = loc.row;
			}

			// Resolve destruction and fire synchronously in this frame, before
			// the bomb is removed so the blast centre is well defined and its
			// own cell is not mistaken for a solid wall.
			mapper.types.bomb.explode( id );

			// Spawn explosion VFX
			mapper.types.vfx.spawn( bombLoc.col, bombLoc.row, { id: 'explosion', fg: 9 } );

			// Remove the bomb and its map object so it cannot respawn on reload.
			mapper.helpers.destroyEntity( id, 'explosion' );

			// Screen shake.
			b8.Renderer.shakeScreen();

			// Explode sound effect.
			b8.Sfx.play( 'weapon/explode/013' );

		}

	}

};

