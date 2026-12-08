#!/bin/python3

"""
 ________                                        ______                       ______     __
|        \                                      /      \                     /      \   |  \
 \$$$$$$$$______    ______    ______   ______  |  $$$$$$\  ______   ______  |  $$$$$$\ _| $$_
   | $$  /      \  /      \  /      \ |      \ | $$   \$$ /      \ |      \ | $$_  \$$|   $$ \
   | $$ |  $$$$$$\|  $$$$$$\|  $$$$$$\ \$$$$$$\| $$      |  $$$$$$\ \$$$$$$\| $$ \     \$$$$$$
   | $$ | $$    $$| $$   \$$| $$   \$$/      $$| $$   __ | $$   \$$/      $$| $$$$      | $$ __
   | $$ | $$$$$$$$| $$      | $$     |  $$$$$$$| $$__/  \| $$     |  $$$$$$$| $$        | $$|  \
   | $$  \$$     \| $$      | $$      \$$    $$ \$$    $$| $$      \$$    $$| $$         \$$  $$
    \$$   \$$$$$$$ \$$       \$$       \$$$$$$$  \$$$$$$  \$$       \$$$$$$$ \$$          \$$$$


Copyright (C) 2013 Michael Fogleman
Copyright (C) 2018/2019 Stefano Peris <stefanoperis.github@gmail.com>

Github repository: <https://github.com/RetroFloppy77/TerraCraft>

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <http://www.gnu.org/licenses/>.
"""

import time
from collections import deque

from pyglet import gl
from pyglet.graphics import get_default_shader

from .blocks import FACES
from .config import NODE_SELECTOR, SECTOR_SIZE, TICKS_PER_SEC
from .utilities import cube_vertices, normalize, sectorize


def iter_neighbors(position):
    """Iterate all the positions neighboring this position"""
    x, y, z = position
    for face in FACES:
        dx, dy, dz = face
        neighbor = x + dx, y + dy, z + dz
        yield neighbor, face


class Sector:
    """A sector is a chunk of the world of the size SECTOR_SIZE in each directions.

    It contains the block description of a sector. As it is initially generated.
    """

    def __init__(self, position):
        self.blocks = {}
        """Location and kind of the blocks in this sector."""

        self.visible = set({})
        """Set of visible blocks if we look at this sector alone"""

        self.outline = set({})
        """Blocks on the outline of the section"""

        self.face_full_cache = set({})

        self.position = position
        """Location of this sector."""

        self.min_block = [i * SECTOR_SIZE for i in position]
        """Minimum location (included) of block in this section."""

        self.max_block = [(i + 1) * SECTOR_SIZE for i in position]
        """Maximum location (excluded) of block in this section."""

    def is_face_full(self, direction):
        """Check if one of the face of this section is full of blocks.

        The direction is a normalized vector from `FACES`."""
        return direction in self.face_full_cache

    def contains(self, pos):
        """True if the position `pos` is inside this sector."""
        return (self.min_block[0] <= pos[0] < self.max_block[0]
                and self.min_block[1] <= pos[1] < self.max_block[1]
                and self.min_block[2] <= pos[2] < self.max_block[2])

    def contains_y(self, y):
        """True if the horizontal plan `y` is inside this sector."""
        return self.min_block[1] <= y < self.max_block[1]

    def contains_y_range(self, ymin, ymax):
        """True if the horizontal plan between `ymin` and `ymax` is inside this
        sector."""
        return self.min_block[1] <= ymax and ymin <= self.max_block[1]

    def blocks_from_face(self, face):
        """Iterate all blocks from a face"""
        axis = 0 if face[0] != 0 else (1 if face[1] != 0 else 2)
        if face[axis] == -1:
            pos = self.min_block[axis]
        else:
            pos = self.max_block[axis] - 1
        for block in self.outline:
            if block[axis] == pos:
                yield block

    def empty(self, pos):
        """Return false if there is no block at this position in this chunk"""
        return pos not in self.blocks

    def get_block(self, position):
        """Return the block stored at this position of this sector. Else None."""
        return self.blocks[position]

    def add_block(self, position, block):
        """Add a block to this chunk only if the `position` is part of this chunk."""
        if not self.contains(position):
            return

        self.blocks[position] = block
        if self.exposed(position):
            self.visible.add(position)
        self.check_neighbors(position)

        for axis in range(3):
            if position[axis] == self.min_block[axis]:
                self.outline.add(position)
                face = [0] * 3
                face[axis] = -1
                face = tuple(face)
                if self.check_face_full(face):
                    self.face_full_cache.add(face)
            elif position[axis] == self.max_block[axis] - 1:
                self.outline.add(position)
                face = [0] * 3
                face[axis] = 1
                face = tuple(face)
                if self.check_face_full(face):
                    self.face_full_cache.add(face)

    def check_face_full(self, face):
        axis = (face[1] != 0) * 1 + (face[2] != 0) * 2
        if face[axis] == -1:
            fixed_pos = self.min_block[axis]
        else:
            fixed_pos = self.max_block[axis] - 1
        axis2 = (axis + 1) % 3
        axis3 = (axis + 2) % 3

        pos = [None] * 3
        pos[axis] = fixed_pos
        for a2 in range(self.min_block[axis2], self.max_block[axis2]):
            for a3 in range(self.min_block[axis3], self.max_block[axis3]):
                pos[axis2] = a2
                pos[axis3] = a3
                block_pos = tuple(pos)
                if block_pos not in self.blocks:
                    return False
        return True

    def remove_block(self, position):
        """Remove a block from this sector at the `position`.

        Returns discarded full faces in case.
        """
        del self.blocks[position]
        self.check_neighbors(position)
        self.visible.discard(position)
        self.outline.discard(position)

        discarded = set({})
        # Update the full faces
        for face in list(self.face_full_cache):
            axis = (face[1] != 0) * 1 + (face[2] != 0) * 2
            if face[axis] == -1:
                border = self.min_block
            else:
                x, y, z = self.max_block
                border = x - 1, y - 1, z - 1
            if position[axis] == border[axis]:
                self.face_full_cache.discard(face)
                discarded.add(face)
        return discarded

    def exposed(self, position):
        """ Returns False if given `position` is surrounded on all 6 sides by
        blocks, True otherwise.
        """
        for neighbor, _face in iter_neighbors(position):
            if self.empty(neighbor):
                return True
        return False

    def check_neighbors(self, position):
        """ Check all blocks surrounding `position` and ensure their visual
        state is current. This means hiding blocks that are not exposed and
        ensuring that all exposed blocks are shown. Usually used after a block
        is added or removed.
        """
        for neighbor, _face in iter_neighbors(position):
            if self.empty(neighbor):
                continue
            if self.exposed(neighbor):
                if neighbor not in self.visible:
                    self.visible.add(neighbor)
            else:
                if neighbor in self.visible:
                    self.visible.remove(neighbor)


class Model(object):
    def __init__(self, batch, group):
        self.batch = batch

        self.group = group

        # Procedural generator
        self._generator = None

        # Mapping from sector position to a pyglet vertex list for shown sectors.
        self._shown = {}

        # Mapping from sector index a list of positions inside that sector.
        self.sectors = {}

        # Actual set of shown sectors
        self.shown_sectors = set({})

        # List of sectors requested but not yet received
        self.requested = set({})

        # Edits (add/remove) targeting sectors that have not been registered
        # yet. They are replayed as soon as the sector arrives, so boundary
        # edits are never lost and never crash the game.
        self.pending = {}

        # Simple function queue implementation. The queue is populated with
        # register/update calls consumed on the main thread.
        self.queue = deque()

        # Set when the model is discarded (e.g. a save reload inside one
        # process); stale generator callbacks then become no-ops.
        self.closed = False

        # Last exception raised while rebuilding a sector mesh (diagnostics).
        self.last_build_error = None

        # Exceptions caught while draining queued operations (diagnostics).
        self.queue_errors = []

    def count_blocks(self):
        """Return the number of blocks in this model (loaded sectors only)."""
        return sum([len(s.blocks) for s in self.sectors.values()])

    def visible_sector_count(self):
        """Number of sectors currently in the player's show window."""
        return len(self.shown_sectors)

    def drawn_sector_count(self):
        """Number of sectors with a live GPU vertex list."""
        return len(self._shown)

    def snapshot_blocks(self):
        """Return a complete ``{position: Block}`` snapshot including edits
        that are still waiting for their sector to stream in.

        Pending removals delete positions; pending adds override generated
        content. This is what must be persisted so a save always matches the
        world the player sees.
        """
        world = {}
        for sector in self.sectors.values():
            world.update(sector.blocks)
        for sector_pos, ops in self.pending.items():
            for op in ops:
                if op[0] == 'add':
                    _, position, block = op
                    world[position] = block
                else:
                    _, position = op
                    world.pop(position, None)
        return world

    def flush_pending(self):
        """Force every pending edit's sector to exist and replay the edits.

        Called before saving so no edit can live only in the pending map.
        Returns the number of pending operations replayed.
        """
        replayed = 0
        for sector_pos in list(self.pending.keys()):
            sector = self.sectors.get(sector_pos)
            if sector is None and self.generator is not None:
                sector = self.generator.generate(sector_pos)
                self.register_sector(sector)
            if sector is None:
                continue
            ops = self.pending.pop(sector_pos)
            for op in ops:
                if op[0] == 'add':
                    _, position, block = op
                    sector.add_block(position, block)
                else:
                    _, position = op
                    if position in sector.blocks:
                        sector.remove_block(position)
                replayed += 1
            self._enqueue(self.update_batch_sector, sector)
        return replayed

    def load_saved_world(self, blocks):
        """Materialize a saved ``{position: Block}`` mapping into sectors.

        Unlike :meth:`add_block`, this never drops blocks whose sector does
        not exist yet: sectors are created on demand and every saved block is
        inserted before the first frame.
        """
        by_sector = {}
        for position, block in blocks.items():
            by_sector.setdefault(sectorize(position), []).append((position, block))

        for sector_pos, entries in by_sector.items():
            sector = Sector(sector_pos)
            for position, block in entries:
                sector.add_block(position, block)
            # Import directly: the saved sector is authoritative and must not
            # trigger duplicate generation or assert on an existing key.
            self.requested.discard(sector_pos)
            self.sectors[sector_pos] = sector
        return len(blocks)

    def close(self):
        """Release all GPU display resources owned by this model."""
        self.closed = True
        self.queue.clear()
        for vertex_list in list(self._shown.values()):
            try:
                vertex_list.delete()
            except Exception:
                pass
        self._shown.clear()
        self.pending.clear()
        self.shown_sectors.clear()
        self.requested.clear()

    @property
    def generator(self):
        return self._generator

    @generator.setter
    def generator(self, generator):
        assert self._generator is None
        generator.set_callback(self.on_sector_received)
        self._generator = generator

    def request_sector(self, sector_pos):
        """Submit a sector for background generation exactly once.

        Returns True if a request was actually submitted. This is the single
        dedup choke point for all streaming requests so the same sector can
        never be generated twice or registered twice.
        """
        if self.closed or self.generator is None:
            return False
        if sector_pos in self.sectors or sector_pos in self.requested:
            return False
        self.requested.add(sector_pos)
        self.generator.request_sector(sector_pos)
        return True

    def on_sector_received(self, chunk):
        """Called when a part of the world is returned.

        This is executed by the generator's worker thread, so the result is
        handed to the main thread through the queue. The queue append is
        thread-safe (deque).
        """
        if self.closed:
            return
        self._enqueue(self.register_sector, chunk)

    def hit_test(self, position, vector, max_distance=NODE_SELECTOR):
        """ Line of sight search from current position. If a block is
        intersected it is returned, along with the block previously in the line
        of sight. If no block is found, return None, None.

        Parameters
        ----------
        position : tuple of len 3
            The (x, y, z) position to check visibility from.
        vector : tuple of len 3
            The line of sight vector.
        max_distance : int
            How many blocks away to search for a hit.

        """
        m = 8
        x, y, z = position
        dx, dy, dz = vector
        previous = None
        for _ in range(max_distance * m):
            checked_position = normalize((x, y, z))
            if checked_position != previous and not self.empty(checked_position):
                return checked_position, previous
            previous = checked_position
            x, y, z = x + dx / m, y + dy / m, z + dz / m
        return None, None

    def empty(self, position, must_be_loaded=False):
        """ Returns True if given `position` does not contain block.

        If `must_be_loaded` is True, this returns False if the block is not yet loaded.
        """
        sector_pos = sectorize(position)
        sector = self.sectors.get(sector_pos, None)
        if sector is None:
            return not must_be_loaded
        return sector.empty(position)

    def exposed(self, position):
        """ Returns False if given `position` is surrounded on all 6 sides by
        blocks, True otherwise.

        """
        x, y, z = position
        for dx, dy, dz in FACES:
            pos = (x + dx, y + dy, z + dz)
            if self.empty(pos, must_be_loaded=True):
                return True
        return False

    def add_block(self, position, block, immediate=True):
        """ Add a block with the given `texture` and `position` to the world.

        Parameters
        ----------
        position : tuple of len 3
            The (x, y, z) position of the block to add.
        block : Block object
            An instance of the Block class.
        immediate : bool
            Whether or not to draw the block immediately.

        """
        sector_pos = sectorize(position)
        sector = self.sectors.get(sector_pos, None)
        if sector is None:
            # Sector not loaded yet. Defer the edit and replay it when the
            # sector registers; the operation is safe and never lost.
            self.pending.setdefault(sector_pos, []).append(('add', position, block))
            # Make sure the sector is actually streaming if it is in view.
            if sector_pos in self.shown_sectors:
                self.request_sector(sector_pos)
            return

        if position in sector.blocks:
            self.remove_block(position, immediate)
        sector.add_block(position, block)
        self._enqueue(self.update_batch_sector, sector)

    def remove_block(self, position, immediate=True):
        """ Remove the block at the given `position`.

        Parameters
        ----------
        position : tuple of len 3
            The (x, y, z) position of the block to remove.
        immediate : bool
            Whether or not to immediately remove block from canvas.

        """
        sector_pos = sectorize(position)
        sector = self.sectors.get(sector_pos)
        if sector is None:
            # The target sector is not ready yet: record the removal so it is
            # applied on registration instead of silently succeeding.
            self.pending.setdefault(sector_pos, []).append(('remove', position, None))
            if sector_pos in self.shown_sectors:
                self.request_sector(sector_pos)
            return

        if position not in sector.blocks:
            # Nothing to do (also covers repeated/duplicate digs).
            return

        discarded = sector.remove_block(position)

        # Removing a block on a sector border can invalidate a previously
        # full face: make sure every adjacent sector the window cares about
        # is streaming. The same check also covers ordinary border blocks
        # whose face-full cache was never populated.
        x, y, z = sector.position
        neighbor_sector_positions = set()
        for face in discarded:
            neighbor_sector_positions.add((x + face[0], y + face[1], z + face[2]))
        # The six block-neighbours of the removed position may live in
        # adjacent sectors even when no full-face cache entry existed.
        for neighbor_pos, _face in iter_neighbors(position):
            nsp = sectorize(neighbor_pos)
            if nsp != sector.position:
                neighbor_sector_positions.add(nsp)

        for neighbor_pos in neighbor_sector_positions:
            if neighbor_pos in self.sectors or neighbor_pos in self.requested:
                continue
            # Only auto-stream neighbours that belong to the active window;
            # the normal register cascade covers the rest as the window moves.
            if neighbor_pos in self.shown_sectors:
                self.request_sector(neighbor_pos)

        self._enqueue(self.update_batch_sector, sector)

    def get_block(self, position):
        """Return a block from this position.

        If no blocks, None is returned.
        """
        sector_pos = sectorize(position)
        sector = self.sectors.get(sector_pos)
        if sector is None:
            return None
        return sector.blocks.get(position, None)

    def update_batch_sector(self, sector):
        """Rebuild the GPU vertex list for one sector.

        The previous vertex list (if any) is always deleted first, so hiding
        or rebuilding a sector releases its allocated vertex range instead
        of accumulating display resources.
        """
        try:
            visible = sector.position in self.shown_sectors

            # Clean up previous display resource for this sector.
            old = self._shown.pop(sector.position, None)
            if old is not None:
                old.delete()

            if visible and sector.visible:
                vertex_data = []
                tex_coords = []

                # Merge all the visible blocks of the sector into one mesh.
                for position in sector.visible:
                    x, y, z = position
                    # cube_vertices returns 6 faces * 4 vertices (quads).
                    quad_verts = cube_vertices(x, y, z, 0.5)
                    quad_tex = sector.get_block(position).tex_coords
                    # Convert quads to triangles for pyglet 2 / modern GL.
                    for face in range(6):
                        vbase = face * 12
                        tbase = face * 8
                        idx = (0, 1, 2, 0, 2, 3)
                        for i in idx:
                            vi = vbase + i * 3
                            ti = tbase + i * 2
                            vertex_data.extend(quad_verts[vi:vi + 3])
                            # The shared default shader declares vec3
                            # tex_coords; the atlas only needs u,v, so pad
                            # with 0 to keep attribute sizes consistent.
                            tex_coords.extend((
                                quad_tex[ti], quad_tex[ti + 1], 0.0))

                program = get_default_shader()
                count = len(vertex_data) // 3
                vertex_list = program.vertex_list(
                    count,
                    gl.GL_TRIANGLES,
                    batch=self.batch,
                    group=self.group,
                    position=('f/static', vertex_data),
                    tex_coords=('f/static', tex_coords),
                )
                self._shown[sector.position] = vertex_list
            self.last_build_error = None
        except Exception as exc:  # noqa: BLE001 - one bad sector must not kill the loop
            self.last_build_error = exc
            # Keep the model usable; report on stderr for terminal probes.
            import traceback
            print('update_batch_sector failed for %s: %r'
                  % (sector.position, exc), flush=True)
            traceback.print_exc()

    def _replay_pending(self, sector):
        """Apply edits that arrived before this sector was registered."""
        ops = self.pending.pop(sector.position, None)
        if not ops:
            return
        for op in ops:
            if op[0] == 'add':
                _, position, block = op
                sector.add_block(position, block)
            else:
                _, position, _block = op
                if position in sector.blocks:
                    sector.remove_block(position)

    def _request_neighbors(self, sector):
        """Stream the six face-neighbours that belong to the show window."""
        x, y, z = sector.position
        for face in FACES:
            # A fully filled face means the neighbour is hidden behind solid
            # blocks and does not need to be streamed for rendering.
            if sector.is_face_full(face):
                continue
            pos = (x + face[0], y + face[1], z + face[2])
            # Must be part of the active window.
            if pos not in self.shown_sectors:
                continue
            self.request_sector(pos)

    def register_sector(self, sector):
        """Add a newly generated sector to the world definition.

        Registration is idempotent: a sector can be delivered by the
        background callback and also produced synchronously during spawn or
        boundary digging. Duplicate delivery merges nothing destructive and
        never raises, so the same position has exactly one Sector and at
        most one display resource.
        """
        pos = sector.position
        existing = self.sectors.get(pos)
        if existing is not None:
            self.requested.discard(pos)
            # Merge any blocks the duplicate result carries that the kept
            # sector is missing (normally the generation is deterministic
            # and the sets are identical).
            for block_position, block in sector.blocks.items():
                if block_position not in existing.blocks:
                    existing.add_block(block_position, block)
            self._replay_pending(existing)
            if pos in self.shown_sectors:
                self._enqueue(self.update_batch_sector, existing)
            return existing

        self.requested.discard(pos)
        self.sectors[pos] = sector
        self._replay_pending(sector)

        if pos in self.shown_sectors:
            # Update the displayed blocks.
            self._enqueue(self.update_batch_sector, sector)

        # Ask for the neighbouring sectors that are inside the show window.
        self._request_neighbors(sector)
        return sector

    def show_sector(self, sector_pos):
        """ Ensure all blocks in the given sector that should be shown are
        drawn to the canvas.

        The position is always recorded as part of the active window; the
        sector content is either rebuilt now (if loaded) or requested from
        the background generator exactly once.
        """
        self.shown_sectors.add(sector_pos)
        sector = self.sectors.get(sector_pos, None)
        if sector is not None:
            self._enqueue(self.update_batch_sector, sector)
            return

        if sector_pos in self.requested:
            # Already streaming; its callback will register and build it.
            return

        # Request immediately when a loaded neighbour already exposes a
        # face toward this sector; the registration cascade covers the
        # remaining window sectors as neighbouring chunks arrive.
        if not self.is_sector_visible(sector_pos):
            return

        self.request_sector(sector_pos)

    def is_sector_visible(self, sector_pos):
        """Check if a sector is visible.

        For now only check if no from a sector position.
        """
        x, y, z = sector_pos
        for dx, dy, dz in FACES:
            pos = (x + dx, y + dy, z + dz)
            neighbor = self.sectors.get(pos, None)
            if neighbor is not None:
                neighbor_face = (-dx, -dy, -dz)
                if not neighbor.is_face_full(neighbor_face):
                    return True
        return False

    def hide_sector(self, sector_pos):
        """ Ensure all blocks in the given sector that should be hidden are
        removed from the canvas.

        """
        self.shown_sectors.discard(sector_pos)
        sector = self.sectors.get(sector_pos, None)
        if sector is not None:
            self._enqueue(self.update_batch_sector, sector)

    def show_only_sectors(self, sector_positions):
        """ Update the shown sectors.

        Show the ones which are not part of the list, and hide the others.
        """
        after_set = set(sector_positions)
        before_set = self.shown_sectors
        hide = before_set - after_set
        # Use a list to respect the order of the sectors
        show = [s for s in sector_positions if s not in before_set]
        for sector_pos in show:
            self.show_sector(sector_pos)
        for sector_pos in hide:
            self.hide_sector(sector_pos)

    def _enqueue(self, func, *args):
        """ Add `func` to the internal queue.

        """
        self.queue.append((func, args))

    def _dequeue(self):
        """ Pop the top function from the internal queue and call it.

        A failure in one queued sector operation is recorded and logged but
        does not abort the rest of the queue or the game update loop: a
        single bad chunk must never crash the process.
        """
        func, args = self.queue.popleft()
        try:
            func(*args)
        except Exception as exc:  # noqa: BLE001
            self.queue_errors.append(repr(exc))
            print('queued world operation %s failed: %r' % (func, exc), flush=True)
            import traceback
            traceback.print_exc()

    def process_queue(self):
        """ Process the entire queue while taking periodic breaks. This allows
        the game loop to run smoothly. The queue contains calls to
        _show_block() and _hide_block() so this method should be called if
        add_block() or remove_block() was called with immediate=False

        """
        start = time.perf_counter()
        while self.queue and time.perf_counter() - start < 1.0 / TICKS_PER_SEC:
            self._dequeue()

    def process_entire_queue(self):
        """ Process the entire queue with no breaks.

        """
        while self.queue:
            self._dequeue()
