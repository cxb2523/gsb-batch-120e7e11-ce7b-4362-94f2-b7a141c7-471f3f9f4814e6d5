#!/usr/bin/python3
# -*- coding: utf-8 -*-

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

import os.path

import pyglet

from game.config import (
    ALPHA_SIZE,
    DOUBLE_BUFFER,
    FULLSCREEN,
    HEIGHT,
    RESIZABLE,
    TICKS_PER_SEC,
    TITLE,
    VSYNC,
    WIDTH,
)
from game.graphics import setup_opengl
from game.scenemanager import SceneManager


def main():
    # The pyglet.resource module handles efficient loading of assets:
    path = ['assets', 'assets/images', 'assets/sounds']
    path = [os.path.abspath(p) for p in path]
    pyglet.resource.path = path
    pyglet.resource.reindex()

    # Create the main game Window, and set its icon.
    # The game's shaders use #version 330, so prefer a 3.3 context; fall
    # back to the legacy 2.1 request and finally to pyglet's default config
    # (which itself picks a capable context on every supported platform).
    window = None
    config_candidates = [
        pyglet.gl.Config(
            alpha_size=ALPHA_SIZE,
            double_buffer=DOUBLE_BUFFER,
            depth_size=24,
            major_version=3,
            minor_version=3,
        ),
        pyglet.gl.Config(
            alpha_size=ALPHA_SIZE,
            double_buffer=DOUBLE_BUFFER,
            depth_size=24,
            major_version=2,
            minor_version=1,
        ),
        None,
    ]
    for config in config_candidates:
        try:
            if config is None:
                window = pyglet.window.Window(
                    width=WIDTH,
                    height=HEIGHT,
                    caption=TITLE,
                    resizable=RESIZABLE,
                    fullscreen=FULLSCREEN,
                    vsync=VSYNC,
                )
            else:
                window = pyglet.window.Window(
                    width=WIDTH,
                    height=HEIGHT,
                    caption=TITLE,
                    resizable=RESIZABLE,
                    fullscreen=FULLSCREEN,
                    vsync=VSYNC,
                    config=config,
                )
            break
        except pyglet.window.NoSuchConfigException:
            continue
    if window is None:  # pragma: no cover - last resort
        window = pyglet.window.Window(
            width=WIDTH,
            height=HEIGHT,
            caption=TITLE,
            resizable=RESIZABLE,
            fullscreen=FULLSCREEN,
            vsync=VSYNC,
        )
    window.set_icon(pyglet.resource.image('icon.png'))

    # Create an instance of the SceneManager, and schedule it to update.
    scene_manager = SceneManager(window=window)
    pyglet.clock.schedule_interval(scene_manager.update, 1.0 / TICKS_PER_SEC)

    # Setup some OpenGL settings (from game.graphics), and start the game loop.
    setup_opengl()
    pyglet.app.run()


if __name__ == '__main__':
    main()
