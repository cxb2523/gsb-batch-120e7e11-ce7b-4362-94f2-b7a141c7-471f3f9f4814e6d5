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

import math
import os
import time

from collections import deque

import pyglet
from pyglet import gl
from pyglet.graphics import Group, ShaderGroup
from pyglet.math import Mat4
from pyglet.media import Player
from pyglet.sprite import Sprite
from pyglet.window import key, mouse

from .blocks import (
    BEDSTONE,
    BRICK,
    BRICK_COBBLESTONE,
    COBBLESTONE,
    DIRT,
    DIRT_WITH_GRASS,
    FACES,
    LEAVES,
    SAND,
    SNOW,
    TREE,
    WOODEN_PLANKS,
)
from .config import (
    FLYING,
    FLYING_SPEED,
    FOG_END,
    GRAVITY,
    HILLS_ON,
    INFO_LABEL_FONTSIZE,
    JUMP_SPEED,
    LOOK_SPEED_X,
    LOOK_SPEED_Y,
    NODE_SELECTOR,
    PLAYER_HEIGHT,
    RUNNING,
    RUNNING_SPEED,
    SECTOR_RADIUS_XZ,
    SECTOR_RADIUS_Y,
    SECTOR_SIZE,
    TERMINAL_VELOCITY,
    TOGGLE_GUI,
    TOGGLE_INFO_LABEL,
    WALKING_SPEED,
)
from .graphics import BlockGroup, sight_vector
from .genworld import WorldGenerator
from .utilities import cube_vertices, normalize, sectorize
from .world import Model


class _NullAudioPlayer:
    """Silent stand-in used when no audio device is available."""

    volume = 1.0
    playing = False

    def queue(self, source):
        return None

    def play(self):
        self.playing = True

    def next_source(self):
        return None

    def position(self, *args, **kwargs):
        return None


class AudioEngine:
    """A high level audio engine for easily playing SFX and Music."""

    def __init__(self, channels=5):
        try:
            self.sfx_players = deque(
                [Player() for _ in range(channels)], maxlen=channels)
            self.music_player = Player()
        except Exception:
            # Headless / CI / remote sessions may have no audio backend; the
            # game logic and the automated probes must keep running.
            self.sfx_players = deque(
                [_NullAudioPlayer() for _ in range(channels)], maxlen=channels)
            self.music_player = _NullAudioPlayer()

    def set_volume(self, percentage):
        """Set the audio volume, as a percentage of 1 to 100.

        :param percentage: int: The volume, as a percentage.
        """
        volume = max(min(1, percentage / 100), 0)
        for player in self.sfx_players:
            player.volume = volume
        self.music_player.volume = volume

    def play(self, source, position=(0, 0, 0)):
        """Play a sound effect on the next available channel.

        :param source: A pyglet audio Source
        :param position: Optional spacial position for the sound.
        """
        player = self.sfx_players[0]
        try:
            player.position = position
        except Exception:
            pass
        player.queue(source)
        if not player.playing:
            player.play()
        else:
            player.next_source()
            player.play()
        self.sfx_players.rotate()

    def play_music(self, source):
        """Play a music track, or switch to a new one.

        :param source: A pyglet audio Source
        """
        self.music_player.queue(source)
        if not self.music_player.playing:
            self.music_player.play()
        else:
            self.music_player.next_source()
            self.music_player.play()


class Scene:
    """A base class for all Scenes to inherit from.

    All Scenes must contain an `update` method. In addition,
    you can also define event handlers for any of the events
    dispatched by the `Window`. Any Scene methods that match
    the Window event names will be automatically set when
    changing to the Scene.
    """

    scene_manager = None        # This is assigned when adding the Scene
    audio = AudioEngine()       # All Scenes share the same AudioEngine

    def update(self, dt):
        raise NotImplementedError


class MenuScene(Scene):
    def __init__(self, window):
        self.window = window
        self.batch = pyglet.graphics.Batch()

        # Create a
        title_image = pyglet.resource.image('TerraCraft.png')
        title_image.anchor_x = title_image.width // 2
        title_image.anchor_y = title_image.height + 10
        position = self.window.width // 2, self.window.height
        self.title_graphic = Sprite(img=title_image, x=position[0], y=position[1], batch=self.batch)

        self.start_label = pyglet.text.Label('Select save & press Enter to start', font_size=25,
                                             x=self.window.width // 2, y=self.window.height // 2,
                                             anchor_x='center', anchor_y='center', batch=self.batch)

        # Create labels for three save slots:
        self.save_slot_labels = []
        for save_slot in [1, 2, 3]:
            self.scene_manager.save.save_slot = save_slot
            # indicate if an existing save exists
            if self.scene_manager.save.has_save_game():
                label_text = f"{save_slot}:  load"
            else:
                label_text = f"{save_slot}:  new game"
            y_pos = 190 - 50 * save_slot
            label = pyglet.text.Label(
                label_text, font_size=20, x=40, y=y_pos, batch=self.batch)
            self.save_slot_labels.append(label)

        # Highlight the default save slot
        self.scene_manager.save.save_slot = 1
        self._highlight_save_slot()

    def update(self, dt):
        pass

    def _highlight_save_slot(self):
        # First reset all labels to white
        for label in self.save_slot_labels:
            label.color = 255, 255, 255, 255
        # Highlight the selected slot
        index = self.scene_manager.save.save_slot - 1
        self.save_slot_labels[index].color = 50, 50, 50, 255

    def on_key_press(self, symbol, modifiers):
        """Event handler for the Window.on_key_press event."""
        if symbol == key.ENTER:
            self.scene_manager.change_scene('GameScene')
        elif symbol == key.ESCAPE:
            self.window.set_exclusive_mouse(False)
            return pyglet.event.EVENT_HANDLED

        if symbol in (key._1, key._2, key._3):
            if symbol == key._1:
                self.scene_manager.save.save_slot = 1
            elif symbol == key._2:
                self.scene_manager.save.save_slot = 2
            elif symbol == key._3:
                self.scene_manager.save.save_slot = 3
            self._highlight_save_slot()

    def on_mouse_press(self, x, y, button, modifiers):
        """Event handler for the Window.on_resize event."""
        self.window.set_exclusive_mouse(True)

    def on_resize(self, width, height):
        """Event handler for the Window.on_resize event."""
        # Keep the graphics centered on resize. pyglet 2 Sprite.position
        # requires a 3-tuple (x, y, z).
        self.title_graphic.position = (width // 2, height, 0)
        self.start_label.x = width // 2
        self.start_label.y = height // 2

    def on_draw(self):
        """Event handler for the Window.on_draw event."""
        self.window.clear()
        self.batch.draw()


class GameScene(Scene):
    def __init__(self, window):
        self.window = window

        # A Batch is a collection of vertex lists for batched rendering.
        self.batch = pyglet.graphics.Batch()

        # The shared default shader used by every world/HUD vertex list in
        # this scene. pyglet 2 batches do not bind a program by themselves:
        # the Group.set_state() callbacks are responsible for program.use().
        self.world_program = pyglet.graphics.get_default_shader()

        # pyglet Groups manages setting/unsetting OpenGL state.
        self.block_group = BlockGroup(
            self.window, pyglet.resource.texture('textures.png'),
            self.world_program, order=0)
        # The crosshair is 2D screen-space geometry drawn with the same
        # shader but a group that keeps the program bound while the UBO has
        # been restored to the window's 2D projection by BlockGroup.
        self.hud_group = ShaderGroup(self.world_program, order=1)
        self.ui_group = Group(order=2)

        # Whether or not the window exclusively captures the mouse.
        self.exclusive = False

        # When flying gravity has no effect and speed is increased.
        self.flying = FLYING

        # Determine if player is running. If false, then player is walking.
        self.running = RUNNING

        # Wether or not all gui elements are drawn.
        self.toggleGui = TOGGLE_GUI

        # Wether or not the fps counter and player coordinates are drawn.
        self.toggleLabel = TOGGLE_INFO_LABEL

        # Strafing is moving lateral to the direction you are facing,
        # e.g. moving to the left or right while continuing to face forward.
        #
        # First element is -1 when moving forward, 1 when moving back, and 0
        # otherwise. The second element is -1 when moving left, 1 when moving
        # right, and 0 otherwise.
        self.strafe = [0, 0]

        # Current (x, y, z) position in the world, specified with floats. Note
        # that, perhaps unlike in math class, the y-axis is the vertical axis.
        self.position = (SECTOR_SIZE // 2, 6, SECTOR_SIZE // 2)

        # First element is rotation of the player in the x-z plane (ground
        # plane) measured from the z-axis down. The second is the rotation
        # angle from the ground plane up. Rotation is in degrees.
        #
        # The vertical plane rotation ranges from -90 (looking straight down) to
        # 90 (looking straight up). The horizontal rotation range is unbounded.
        self.rotation = (0, 0)

        # Which sector the player is currently in.
        self.sector = None

        # True if the location of the camera have changed between an update
        self.frustum_updated = False

        # Velocity in the y (upward) direction.
        self.dy = 0

        # A list of blocks the player can place. Hit num keys to cycle.
        self.inventory = [DIRT, DIRT_WITH_GRASS, SAND, SNOW, COBBLESTONE,
                          BRICK_COBBLESTONE, BRICK, TREE, LEAVES, WOODEN_PLANKS]

        # The current block the user can place. Hit num keys to cycle.
        self.block = self.inventory[0]

        # Convenience list of num keys.
        self.num_keys = [key._1, key._2, key._3, key._4, key._5,
                         key._6, key._7, key._8, key._9, key._0]

        # Instance of the model that handles the world.
        self.model = Model(batch=self.batch, group=self.block_group)

        # The crosshairs at the center of the screen. The default shader
        # declares a vec3 position attribute, so each of the 4 vertices needs
        # 3 components (the initial values are replaced on resize anyway).
        self.reticle = self.world_program.vertex_list(
            4,
            gl.GL_LINES,
            batch=self.batch,
            group=self.hud_group,
            position=('i', (0,) * 12),
            colors=('Bn', (0,) * 16),
        )

        # The highlight around focused block.
        indices = [0, 1, 1, 2, 2, 3, 3, 0, 4, 7, 7, 6, 6, 5, 5, 4, 0, 4, 1, 7, 2, 6, 3, 5]
        self.highlight = self.world_program.vertex_list_indexed(
            24,
            gl.GL_LINES,
            indices,
            batch=self.batch,
            group=self.block_group,
            position=('f', [0.0] * 72),
            colors=('Bn', [0] * 96),
        )

        # The label that is displayed in the top left of the canvas.
        self.info_label = pyglet.text.Label(
            '',
            font_name='Arial',
            font_size=INFO_LABEL_FONTSIZE,
            x=10,
            y=self.window.height - 10,
            anchor_x='left',
            anchor_y='top',
            color=(0, 0, 0, 255),
            batch=self.batch,
            group=self.ui_group,
        )

        # Boolean whether to display loading screen.
        self.initialized = False
        self._fps = 0.0

        # Some environmental SFX to preload.
        self.jump_sfx = pyglet.resource.media('jump.wav', streaming=False)
        self.destroy_sfx = pyglet.resource.media('dirt.wav', streaming=False)

        self.on_resize(self.window.width, self.window.height)

    def set_exclusive_mouse(self, exclusive):
        """ If `exclusive` is True, the game will capture the mouse, if False
        the game will ignore the mouse.

        """
        self.window.set_exclusive_mouse(exclusive)
        self.exclusive = exclusive

    def get_sight_vector(self):
        """ Returns the current line of sight vector indicating the direction
        the player is looking.

        """
        return sight_vector(self.rotation)

    def get_motion_vector(self):
        """ Returns the current motion vector indicating the velocity of the
        player.

        Returns
        -------
        vector : tuple of len 3
            Tuple containing the velocity in x, y, and z respectively.

        """
        if any(self.strafe):
            x, y = self.rotation
            strafe = math.degrees(math.atan2(*self.strafe))
            y_angle = math.radians(y)
            x_angle = math.radians(x + strafe)
            if self.flying:
                m = math.cos(y_angle)
                dy = math.sin(y_angle)
                if self.strafe[1]:
                    # Moving left or right.
                    dy = 0.0
                    m = 1
                if self.strafe[0] > 0:
                    # Moving backwards.
                    dy *= -1
                # When you are flying up or down, you have less left and right
                # motion.
                dx = math.cos(x_angle) * m
                dz = math.sin(x_angle) * m
            else:
                dy = 0.0
                dx = math.cos(x_angle)
                dz = math.sin(x_angle)
        elif self.flying and not self.dy == 0:
            dx = 0.0
            dy = self.dy
            dz = 0.0
        else:
            dy = 0.0
            dx = 0.0
            dz = 0.0
        return dx, dy, dz

    def _ensure_sector_for_position(self, position):
        """Synchronously make sure the sector containing `position` exists.

        Used during startup/load so collision and ground queries never face a
        missing sector. Normal streaming still uses the background generator
        for everything else.
        """
        generator = self.model.generator
        sector_position = sectorize(position)
        if sector_position in self.model.sectors or generator is None:
            return self.model.sectors.get(sector_position)
        sector = generator.generate(sector_position)
        self.model.register_sector(sector)
        return sector

    def _settle_player(self, steps=40, dt=1.0 / 120.0):
        """Run a few physics sub-steps with no input so the player rests on
        the ground before the first rendered frame / probe measurement."""
        self.strafe = [0, 0]
        for _ in range(steps):
            self._update(dt)

    def place_player_safely(self, position):
        """Place a loaded/saved player without letting them fall into a
        missing floor.

        The sectors around the spawn point are materialized first (saved
        blocks are already present; any gap is generated synchronously),
        then gravity/collision is stepped briefly so the player comes to
        rest on solid ground.
        """
        x, y, z = position
        # Cover the vertical span the player body and the immediate ground
        # queries can touch (player height is 2 blocks).
        for yy in range(int(math.floor(y)) - 3, int(math.ceil(y)) + PLAYER_HEIGHT + 1):
            self._ensure_sector_for_position((x, float(yy), z))
        self.position = (float(x), float(y), float(z))
        self.dy = 0.0
        self._settle_player()
        self.frustum_updated = True

    def init_player_on_summit(self, start=None):
        """Make sure the sector containing the actor is loaded and place the
        player on top of the terrain with enough headroom."""
        generator = self.model.generator
        x, y, z = self.position if start is None else start
        self.position = (x, y, z)
        free_height = 0
        limit = 100
        while free_height < PLAYER_HEIGHT and limit:
            pos = (x, y, z)
            sector_position = sectorize(pos)
            if sector_position not in self.model.sectors:
                sector = generator.generate(sector_position)
                self.model.register_sector(sector)
            if self.model.empty(pos):
                free_height += 1
            else:
                free_height = 0
            y += 1
            limit -= 1

        position = (x, y - PLAYER_HEIGHT + 1, z)
        self.position = position
        self.dy = 0.0
        # Let collision settle the exact standing height.
        self._settle_player()
        self.frustum_updated = True

    def update(self, dt):
        """This method is scheduled to be called repeatedly by the pyglet clock."""
        if dt > 0:
            instant_fps = 1.0 / dt
            self._fps = (0.9 * self._fps + 0.1 * instant_fps) if self._fps else instant_fps

        if not self.initialized:
            self.set_exclusive_mouse(True)

            save = self.scene_manager.save
            save_meta = None
            has_save = False
            if save.has_save_game():
                # load_world() now materializes every saved sector into the
                # model before anything else runs, so saved blocks can never
                # be dropped because a chunk is "not ready". It returns the
                # save metadata (seed, player position) or None on failure.
                save_meta = save.load_world(self.model)
                has_save = save_meta is not None

            # The generator is always created: streaming, collision's
            # enclosure bounds and (for new worlds) terrain all depend on it.
            seed = save_meta.get('seed') if save_meta else None
            if seed is None:
                # Test/automation hook: a fixed seed makes scripted probes
                # deterministic. Normal players never set this variable.
                env_seed = os.environ.get('TERRACRAFT_QA_SEED')
                if env_seed:
                    try:
                        seed = int(env_seed)
                    except ValueError:
                        seed = None
            generator = WorldGenerator(seed=seed)
            generator.y = self.position[1]
            generator.hills_enabled = HILLS_ON
            self.model.generator = generator

            if has_save:
                # Restore the saved player location and guarantee solid ground
                # (and headroom) before the first physics tick, so the player
                # can never fall through a not-yet-generated floor.
                saved_player = save_meta.get('player')
                if saved_player:
                    self.position = (float(saved_player[0]),
                                     float(saved_player[1]),
                                     float(saved_player[2]))
                self.place_player_safely(self.position)
            else:
                self.init_player_on_summit()

            # Force the first update to recompute the shown-sector window from
            # the (possibly restored) position.
            self.sector = None
            self.frustum_updated = True
            self.initialized = True

        self.model.process_queue()

        if self.frustum_updated:
            sector = sectorize(self.position)
            self.update_shown_sectors(self.position, self.rotation)
            self.sector = sector
            self.frustum_updated = False

        m = 8
        dt = min(dt, 0.2)
        for _ in range(m):
            self._update(dt / m)

    def _update(self, dt):
        """ Private implementation of the `update()` method. This is where most
        of the motion logic lives, along with gravity and collision detection.

        Parameters
        ----------
        dt : float
            The change in time since the last call.

        """
        # walking
        speed = FLYING_SPEED if self.flying else RUNNING_SPEED if self.running else WALKING_SPEED
        d = dt * speed  # distance covered this tick.
        dx, dy, dz = self.get_motion_vector()
        # New position in space, before accounting for gravity.
        dx, dy, dz = dx * d, dy * d, dz * d
        # gravity
        if not self.flying:
            # Update your vertical speed: if you are falling, speed up until you
            # hit terminal velocity; if you are jumping, slow down until you
            # start falling.
            self.dy -= dt * GRAVITY
            self.dy = max(self.dy, -TERMINAL_VELOCITY)
            dy += self.dy * dt
        # collisions
        x, y, z = self.position
        x, y, z = self.collide((x + dx, y + dy, z + dz), PLAYER_HEIGHT)

        position = (x, y, z)
        if self.position != position:
            self.position = position
            self.frustum_updated = True

    def collide(self, position, height):
        """ Checks to see if the player at the given `position` and `height`
        is colliding with any blocks in the world.

        Parameters
        ----------
        position : tuple of len 3
            The (x, y, z) position to check for collisions at.
        height : int or float
            The height of the player.

        Returns
        -------
        position : tuple of len 3
            The new position of the player taking into account collisions.

        """
        # How much overlap with a dimension of a surrounding block you need to
        # have to count as a collision. If 0, touching terrain at all counts as
        # a collision. If .49, you sink into the ground, as if walking through
        # tall DIRT_WITH_GRASS. If >= .5, you'll fall through the ground.
        pad = 0.25
        p = list(position)
        np = normalize(position)
        for face in FACES:  # check all surrounding blocks
            for i in range(3):  # check each dimension independently
                if not face[i]:
                    continue
                # How much overlap you have with this dimension.
                d = (p[i] - np[i]) * face[i]
                if d < pad:
                    continue
                for dy in range(height):  # check each height
                    op = list(np)
                    op[1] -= dy
                    op[i] += face[i]
                    if self.model.empty(tuple(op), must_be_loaded=True):
                        continue
                    p[i] -= (d - pad) * face[i]
                    if face == (0, -1, 0) or face == (0, 1, 0):
                        # You are colliding with the ground or ceiling, so stop
                        # falling / rising.
                        self.dy = 0
                    break

        generator = self.model.generator
        if generator is None:
            # colliding with the virtual floor
            # to avoid to fall infinitely.
            p[1] = max(-1.25, p[1])
        else:
            if generator.enclosure:
                # Force the player inside the enclosure
                s = generator.enclosure_size
                if p[0] < -s:
                    p[0] = -s
                elif p[0] > s:
                    p[0] = s
                if p[2] < -s:
                    p[2] = -s
                elif p[2] > s:
                    p[2] = s

        return tuple(p)

    def update_shown_sectors(self, position, rotation):
        """Update the shown-sector window so display/hiding always follows
        the player's position.

        A sector is an 8^3 block region. The window is a horizontal diamond
        whose radius matches the fog distance and a small vertical radius
        covering the terrain band. Candidates are sorted by Manhattan
        distance so the closest sectors are requested/built first.
        """
        sector = sectorize(position)
        if self.sector == sector:
            # The window is keyed by the player's sector; while the player
            # stays inside the same sector the exact same set stays shown.
            return

        pad_xz = SECTOR_RADIUS_XZ
        if pad_xz is None:
            pad_xz = int(FOG_END) // SECTOR_SIZE
        pad_y = SECTOR_RADIUS_Y

        sectors_to_show = []
        x0, y0, z0 = sector
        for dx in range(-pad_xz, pad_xz + 1):
            for dz in range(-pad_xz, pad_xz + 1):
                # Horizontal diamond aligned with the fog radius.
                if abs(dx) + abs(dz) > pad_xz:
                    continue
                for dy in range(-pad_y, pad_y + 1):
                    dist = abs(dx) + abs(dy) + abs(dz)
                    sectors_to_show.append((dist, x0 + dx, y0 + dy, z0 + dz))

        # Sort by distance to the player so closest sectors are displayed
        # and requested first.
        sectors_to_show = sorted(sectors_to_show)
        sectors_to_show = [s[1:] for s in sectors_to_show]
        self.model.show_only_sectors(sectors_to_show)

    def on_mouse_press(self, x, y, button, modifiers):
        """Handle mouse press for block placement/removal."""
        if self.exclusive:
            vector = self.get_sight_vector()
            block, previous = self.model.hit_test(self.position, vector)
            if button == mouse.RIGHT or (button == mouse.LEFT and modifiers & key.MOD_CTRL):
                # On OSX, control + left click = right click.
                if previous:
                    self.model.add_block(previous, self.block)
            elif button == mouse.LEFT and block:
                texture = self.model.get_block(block)
                if texture != BEDSTONE:
                    self.model.remove_block(block)
                    self.audio.play(self.destroy_sfx)
        else:
            self.set_exclusive_mouse(True)

    def on_mouse_motion(self, x, y, dx, dy):
        """Event handler for the Window.on_mouse_motion event.

        Called when the player moves the mouse.

        Parameters
        ----------
        x, y : int
            The coordinates of the mouse click. Always center of the screen if
            the mouse is captured.
        dx, dy : float
            The movement of the mouse.

        """
        if self.exclusive:
            x, y = self.rotation
            x, y = x + dx * LOOK_SPEED_X, y + dy * LOOK_SPEED_Y
            y = max(-90, min(90, y))
            rotation = (x, y)
            if self.rotation != rotation:
                self.rotation = rotation
                self.frustum_updated = True

    def on_key_press(self, symbol, modifiers):
        """Handle key presses."""
        if symbol == key.W:
            self.strafe[0] -= 1
        elif symbol == key.S:
            self.strafe[0] += 1
        elif symbol == key.A:
            self.strafe[1] -= 1
        elif symbol == key.D:
            self.strafe[1] += 1
        elif symbol == key.SPACE:
            if self.flying:
                # 0.1 positive value allows vertical flight up.
                self.dy = 0.1 * JUMP_SPEED
            elif self.dy == 0:
                self.dy = JUMP_SPEED
                self.audio.play(self.jump_sfx)
        elif symbol == key.LCTRL:
            self.running = True
        elif symbol == key.LSHIFT:
            if self.flying:
                # -0.1 negative value allows vertical flight down.
                self.dy = -0.1 * JUMP_SPEED
            elif self.dy == 0:
                self.dy = JUMP_SPEED
        elif symbol == key.ESCAPE:
            self.set_exclusive_mouse(False)
            return pyglet.event.EVENT_HANDLED
        elif symbol == key.TAB:
            self.flying = not self.flying
        elif symbol == key.F1:
            self.scene_manager.change_scene("HelpScene")
        elif symbol == key.F2:
            self.toggleGui = not self.toggleGui
        elif symbol == key.F3:
            self.toggleLabel = not self.toggleLabel
        elif symbol == key.F5:
            self.scene_manager.save.save_world(
                self.model,
                player_position=self.position,
                seed=getattr(self.model.generator, 'seed', None),
            )
        elif symbol == key.F12:
            pyglet.image.get_buffer_manager().get_color_buffer().save('screenshot.png')
        elif symbol in self.num_keys:
            index = (symbol - self.num_keys[0]) % len(self.inventory)
            self.block = self.inventory[index]
        elif symbol == key.ENTER:
            self.scene_manager.change_scene('MenuScene')

    def on_key_release(self, symbol, modifiers):
        """Event handler for the Window.on_key_release event.

        Called when the player releases a key. See pyglet docs for key
        mappings.

        Parameters
        ----------
        symbol : int
            Number representing the key that was pressed.
        modifiers : int
            Number representing any modifying keys that were pressed.

        """
        if symbol == key.W:
            self.strafe[0] += 1
        elif symbol == key.S:
            self.strafe[0] -= 1
        elif symbol == key.A:
            self.strafe[1] += 1
        elif symbol == key.D:
            self.strafe[1] -= 1
        elif symbol == key.SPACE:
            self.dy = 0
        elif symbol == key.LCTRL:
            self.running = False
        elif symbol == key.LSHIFT:
            self.dy = 0
        elif symbol == key.P:
            breakpoint()

    def on_resize(self, width, height):
        """Called when the window is resized to a new `width` and `height`."""
        # Reset the info label and reticle positions.
        self.info_label.y = height - 10
        x, y = width // 2, height // 2
        n = 10
        # 2D UI vertices in screen space, z=0.
        self.reticle.position[:] = (
            x - n, y, 0,
            x + n, y, 0,
            x, y - n, 0,
            x, y + n, 0,
        )
        self.reticle.colors[:] = (255, 255, 255, 255) * 4

    def on_draw(self):
        """Draw the scene."""
        self.window.clear()
        gl.glClear(gl.GL_COLOR_BUFFER_BIT | gl.GL_DEPTH_BUFFER_BIT)
        # Set the current position/rotation before drawing.
        self.block_group.position = self.position
        self.block_group.rotation = self.rotation

        # Update HUD state before drawing.
        if self.toggleGui:
            self.draw_focused_block()
            if self.toggleLabel:
                self.draw_label()
            else:
                self.info_label.text = ""
        else:
            self.highlight.position[:] = [0.0] * 72
            self.highlight.colors[:] = [0] * 96
            self.info_label.text = ""

        # Draw world and UI.
        self.batch.draw()

    def get_focus_block(self):
        vector = self.get_sight_vector()
        block = self.model.hit_test(self.position, vector)[0]
        return block

    def draw_focused_block(self):
        """Draw black edges around the block that is currently under the crosshairs."""
        block = self.get_focus_block()
        if block:
            x, y, z = block
            self.highlight.position[:] = cube_vertices(x, y, z, 0.51)
            self.highlight.colors[:] = [0, 0, 0, 255] * 24
        else:
            # Make invisible by setting alpha to 0.
            self.highlight.position[:] = [0.0] * 72
            self.highlight.colors[:] = [0] * 96

    def draw_label(self):
        """Update the label in the top left of the screen."""
        x, y, z = self.position
        elements = [
            "FPS = [%02d]" % int(self._fps),
            "COORDS = [%.2f, %.2f, %.2f]" % (x, y, z),
            "SECTORS = %d [+%d]" % (len(self.model.sectors), len(self.model.requested)),
            "VISIBLE = %d (%d drawn)" % (
                len(self.model.shown_sectors), len(self.model._shown)),
            "BLOCKS = %d" % self.model.count_blocks(),
        ]
        self.info_label.text = ' : '.join(elements)


class HelpScene(Scene):
    def __init__(self, window):
        self.window = window
        self.batch = pyglet.graphics.Batch()

        self.labels = []
        self.text_strings = ["  GAME OPTIONS",
                             "* Left click mouse to destroy block",
                             "* Right click mouse to create block",
                             "* Press keys 1 through 0 to choose block type",
                             "* Press F2 key to hide block selection",
                             "* Press F3 key to hide debug stats"]

        self.return_label = pyglet.text.Label("Press any key to return to game", font_size=25,
                                              x=self.window.width // 2, y=20, anchor_x='center',
                                              color=(0, 50, 50, 255), batch=self.batch)

        self.spacing = 60
        y_position = self.window.height - self.spacing

        for string in self.text_strings:
            self.labels.append(pyglet.text.Label(string, font_size=22, x=40, y=y_position,
                                                 color=(0, 50, 50, 255), batch=self.batch))
            y_position -= self.spacing

        self.on_resize(*self.window.get_size())

    def on_resize(self, width, height):
        y_position = height - self.spacing
        for label in self.labels:
            label.y = y_position
            y_position -= self.spacing

    def update(self, dt):
        pass

    def on_key_press(self, symbol, modifiers):
        self.scene_manager.change_scene("GameScene")
        return pyglet.event.EVENT_HANDLED

    def on_draw(self):
        self.window.clear()
        self.batch.draw()
