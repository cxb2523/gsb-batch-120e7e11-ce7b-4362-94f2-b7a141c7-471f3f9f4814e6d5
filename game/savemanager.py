#!/usr/bin/python3
# -*- coding: utf-8 -*-

"""
 ________                                        ______                       ______     __
|        \                                      /      \                     /      \   |  \
 \$$$$$$$$______    ______    ______   ______  |  $$$$$$\  ______   ______  |  $$$$$$\ _| $$_
   | $$  /      \  /      \  /      \ |      \ | $$   \$$ /      \ |      \ | $$_  \$$|   $$ \
   | $$ |  $$$$$$\|  $$$$$$\|  $$$$$$\ \$$$$$$\| $$      |  $$$$$$\ \$$$$$$\| $$ \     \$$$$$$
   | $$ | $$    $$| $$   \$$| $$   \$$/      $$| $$__  /| $$     \| $$     \| $$  \$$  $$
    \$$   \$$$$$$$ \$$       \$$       \$$$$$$$  \$$$$$$  \$$       \$$$$$$$  \$$       \$$$$$$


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

import os
import pickle
import tempfile
from time import gmtime, strftime

import pyglet


SAVE_FORMAT_VERSION = 2
SAVE_MAGIC = '__terracraft_save__'


class SaveManager(object):
    """SaveManager handles saving/loading of worlds and options.

    An internal dictionary (self._data) holds persistent data
    such as options, inventory, etc. To make accessing this easier,
    the "magic methods" `__getitem__` and `__setitem__` are used to
    add dictionary-like behavior to `SaveManager`.
    """

    def __init__(self):
        """Get the appropriate OS specific save path."""
        self.save_path = pyglet.resource.get_settings_path('TerraCraft')
        self.save_file = 'saveworld{}.dat'
        self.config_file = 'config.json'
        self.save_slot = 0

        self._data = {'revision': 0,
                      'options': {},
                      'inventory': {}}

        # Metadata of the most recently loaded save (seed, player position).
        self.last_loaded_meta = None

    @staticmethod
    def timestamp_print(txt):
        print((strftime("%d-%m-%Y %H:%M:%S | ", gmtime()) + str(txt)),
              flush=True)

    def save_file_path(self):
        """Absolute path of the save file for the current slot."""
        save_file = self.save_file.format(self.save_slot)
        return os.path.join(self.save_path, save_file)

    def has_save_game(self):
        """Returns True if the save path and file exist."""
        return os.path.exists(self.save_file_path())

    def load_world(self, model):
        """Load the current slot save into `model`.

        Returns the save metadata dict on success (always truthy), or None if
        the save is missing/corrupt. Every saved block is materialized into
        sectors before returning, so loading can never lose blocks because a
        chunk was not ready.
        """
        save_file_path = self.save_file_path()
        self.timestamp_print('start loading...')

        try:
            with open(save_file_path, 'rb') as file:
                loaded = pickle.load(file)

            if isinstance(loaded, dict) and loaded.get(SAVE_MAGIC) == SAVE_FORMAT_VERSION:
                blocks = loaded.get('blocks', {})
                meta = {
                    'version': SAVE_FORMAT_VERSION,
                    'seed': loaded.get('seed'),
                    'player': loaded.get('player'),
                }
            else:
                # Legacy format: a bare {position: Block} mapping.
                blocks = loaded
                meta = {'version': 1, 'seed': None, 'player': None}

            count = model.load_saved_world(blocks)

            # Build the display meshes for the restored sectors immediately;
            # the GL context exists by the time the GameScene updates.
            model.process_entire_queue()

            self.last_loaded_meta = meta
            self.timestamp_print(
                'Loading completed: %d blocks, seed=%r, player=%r.'
                % (count, meta['seed'], meta['player']))
            return meta
        except Exception:
            # If loading fails for ANY reason, report failure so the caller
            # generates a fresh map instead of running on a half-loaded world.
            self.timestamp_print('Loading failed! Generating a new map.')
            import traceback
            traceback.print_exc()
            return None

    def save_world(self, model, player_position=None, seed=None):
        """Persist the whole world for the current slot.

        The file is written atomically (temp file + os.replace) so an
        interrupted save can never leave a half-written save behind. All
        loaded sector blocks and any pending edits are included.
        """
        save_file_path = self.save_file_path()
        self.timestamp_print('start saving...')

        # If the save directory doesn't exist, create it.
        if not os.path.exists(self.save_path):
            self.timestamp_print('creating directory: {}'.format(self.save_path))
            os.makedirs(self.save_path, exist_ok=True)

        # Make sure edits waiting for a streaming sector are merged in.
        model.flush_pending()
        world = model.snapshot_blocks()

        payload = {
            SAVE_MAGIC: SAVE_FORMAT_VERSION,
            'version': SAVE_FORMAT_VERSION,
            'seed': seed,
            'player': tuple(player_position) if player_position is not None else None,
            'blocks': world,
        }

        # Atomic write: dump to a temp file in the same directory, then
        # replace the real save in one operation.
        directory = os.path.dirname(save_file_path)
        fd, tmp_path = tempfile.mkstemp(
            prefix='.saveworld-', suffix='.tmp', dir=directory)
        try:
            with os.fdopen(fd, 'wb') as file:
                pickle.dump(payload, file, protocol=pickle.HIGHEST_PROTOCOL)
                file.flush()
                os.fsync(file.fileno())
            os.replace(tmp_path, save_file_path)
        except Exception:
            try:
                os.remove(tmp_path)
            except OSError:
                pass
            raise

        self.timestamp_print('saving completed: %d blocks -> %s'
                             % (len(world), save_file_path))
        return save_file_path

    def __getitem__(self, item):
        return self._data.get(item)

    def __setitem__(self, key, item):
        self._data[key] = item

    def get(self, item, default):
        return self._data.get(item, default)

    def keys(self):
        return self._data.keys()
