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

import math
from ctypes import c_float

from pyglet.gl import (
    GL_COLOR_BUFFER_BIT,
    GL_CULL_FACE,
    GL_DEPTH_BUFFER_BIT,
    GL_DEPTH_TEST,
    GL_FOG,
    GL_FOG_COLOR,
    GL_FOG_END,
    GL_FOG_HINT,
    GL_FOG_MODE,
    GL_FOG_START,
    GL_LINEAR,
    GL_MODELVIEW,
    GL_NEAREST,
    GL_PROJECTION,
    GL_QUADS,
    GL_TEXTURE_2D,
    GL_TEXTURE_MAG_FILTER,
    GL_TEXTURE_MIN_FILTER,
    GLfloat,
    glBindTexture,
    glClearColor,
    glColor3d,
    glDisable,
    glEnable,
    glFogf,
    glFogfv,
    glFogi,
    glHint,
    glLoadIdentity,
    glMatrixMode,
    glOrtho,
    glRotatef,
    glTexParameteri,
    glTranslatef,
    glViewport,
)
from pyglet.graphics import Group
from pyglet.math import Mat4

from .config import FOG_END, FOG_START


def setup_fog():
    """Configure the OpenGL fog properties."""
    # Enable fog. Fog "blends a fog color with each rasterized pixel fragment's
    # post-texturing color."
    glEnable(GL_FOG)
    # Set the fog color.
    glFogfv(GL_FOG_COLOR, (GLfloat * 4)(0.5, 0.69, 1.0, 1.0))
    # Say we have no preference between rendering speed and quality.
    glHint(GL_FOG_HINT, GL_DONT_CARE)
    # Specify the equation used to compute the blending factor.
    glFogi(GL_FOG_MODE, GL_LINEAR)
    # How close and far away fog starts and ends. The closer the start and end,
    # the denser the fog in the fog range.
    glFogf(GL_FOG_START, FOG_START)
    glFogf(GL_FOG_END, FOG_END)


def setup_opengl():
    """ Basic OpenGL configuration.

    """
    # Set the color of "clear", i.e. the sky, in rgba.
    glClearColor(0.5, 0.69, 1.0, 1)
    # Enable culling (not rendering) of back-facing facets -- facets that aren't
    # visible to you.
    glEnable(GL_CULL_FACE)
    # Set the texture minification/magnification function to GL_NEAREST (nearest
    # in Manhattan distance) to the specified texture coordinates. GL_NEAREST
    # "is generally faster than GL_LINEAR, but it can produce textured images
    # with sharper edges because the transition between texture elements is not
    # as smooth."
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST)
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST)
    setup_fog()


def _perspective(fovy_deg, aspect, z_near, z_far):
    f = 1.0 / math.tan(math.radians(fovy_deg) / 2.0)
    m = (GLfloat * 16)(
        f / aspect, 0.0, 0.0, 0.0,
        0.0, f, 0.0, 0.0,
        0.0, 0.0, (z_far + z_near) / (z_near - z_far), -1.0,
        0.0, 0.0, (2.0 * z_far * z_near) / (z_near - z_far), 0.0,
    )
    return m


class BlockGroup(Group):
    """A Group for all 3D elements, such as Blocks.

    This Group will set a 3D projection for rendering
    any objects that are assigned to it. When finished,
    it will reset to a default 2D projection.
    """

    def __init__(self, window, texture, order=0, parent=None):
        super().__init__(order=order, parent=parent)
        self.window = window
        self.texture = texture
        self.rotation = (0.0, 0.0)
        self.position = (0.0, 0.0, 0.0)

    def set_state(self):
        # Bind the texture, and set a 3D projection.
        glEnable(self.texture.target)
        glBindTexture(self.texture.target, self.texture.id)

        glColor3d(1, 1, 1)
        width, height = self.window.get_framebuffer_size()
        glEnable(GL_DEPTH_TEST)
        glViewport(0, 0, width, height)
        glMatrixMode(GL_PROJECTION)
        glLoadIdentity()
        try:
            from pyglet.gl import gluPerspective
            gluPerspective(65.0, width / float(height), 0.1, 60.0)
        except Exception:
            glLoadMatrixf = None
            # Fallback for environments without gluPerspective.
            from pyglet.gl import glMultMatrixf
            glMultMatrixf(_perspective(65.0, width / float(height), 0.1, 60.0))
        glMatrixMode(GL_MODELVIEW)
        glLoadIdentity()
        x, y = self.rotation
        glRotatef(x, 0, 1, 0)
        glRotatef(-y, math.cos(math.radians(x)), 0, math.sin(math.radians(x)))
        x, y, z = self.position
        glTranslatef(-x, -y, -z)

    def unset_state(self):
        # Set a 2D projection when finished.
        glDisable(self.texture.target)
        width, height = self.window.get_framebuffer_size()
        glDisable(GL_DEPTH_TEST)
        glViewport(0, 0, width, height)
        glMatrixMode(GL_PROJECTION)
        glLoadIdentity()
        glOrtho(0, max(1, width), 0, max(1, height), -1, 1)
        glMatrixMode(GL_MODELVIEW)
        glLoadIdentity()

    def __hash__(self):
        return hash((self.texture.target, self.texture.id, self.order, self.parent))

    def __eq__(self, other):
        return (self.__class__ is other.__class__ and
                self.texture.target == other.texture.target and
                self.texture.id == other.texture.id and
                self.order == other.order and
                self.parent == other.parent)

    def __repr__(self):
        return '%s(id=%d)' % (self.__class__.__name__, self.texture.id)
