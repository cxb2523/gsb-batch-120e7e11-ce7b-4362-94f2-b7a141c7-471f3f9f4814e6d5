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

from pyglet.gl import (
    GL_COLOR_BUFFER_BIT,
    GL_CULL_FACE,
    GL_DEPTH_BUFFER_BIT,
    GL_DEPTH_TEST,
    GL_DONT_CARE,
    GL_LINEAR,
    GL_NEAREST,
    GL_TEXTURE0,
    GL_TEXTURE_2D,
    GL_TEXTURE_MAG_FILTER,
    GL_TEXTURE_MIN_FILTER,
    GLfloat,
    glActiveTexture,
    glBindTexture,
    glClearColor,
    glDisable,
    glEnable,
    glTexParameteri,
    glViewport,
)
# pyglet 2 moved the legacy fixed-function GL1 tokens/entry points (fog and
# the matrix stack) into pyglet.gl.gl_compat; they are no longer re-exported
# by the pyglet.gl namespace.
from pyglet.gl.gl_compat import (
    GL_FOG,
    GL_FOG_COLOR,
    GL_FOG_END,
    GL_FOG_HINT,
    GL_FOG_MODE,
    GL_FOG_START,
    glFogf,
    glFogfv,
    glFogi,
    glHint,
)
from pyglet.graphics import Group
from pyglet.math import Mat4, Vec3

from .config import FOG_END, FOG_START


def sight_vector(rotation):
    """Return the world-space look direction for a (yaw, pitch) rotation.

    This must stay identical to GameScene.get_sight_vector so that the
    rendered camera and the block ray-picking agree.
    """
    x, y = rotation
    m = math.cos(math.radians(y))
    dy = math.sin(math.radians(y))
    dx = math.cos(math.radians(x - 90)) * m
    dz = math.sin(math.radians(x - 90)) * m
    return dx, dy, dz


def camera_matrices(position, rotation, aspect, fov_deg=65.0, z_near=0.1, z_far=60.0):
    """Build the (projection, view) Mat4 pair for the player camera.

    pyglet 2 default shaders read the shared ``WindowBlock`` UBO, so the
    camera is expressed through Mat4 matrices instead of the legacy
    glMatrixMode/glRotatef fixed-function calls (which the #version 330
    shaders ignore).
    """
    projection = Mat4.perspective_projection(aspect, z_near, z_far, fov=fov_deg)
    fx, fy, fz = sight_vector(rotation)
    eye = Vec3(float(position[0]), float(position[1]), float(position[2]))
    target = Vec3(eye.x + fx, eye.y + fy, eye.z + fz)
    view = Mat4.look_at(eye, target, Vec3(0.0, 1.0, 0.0))
    return projection, view


def ortho_2d_matrix(width, height):
    """The default 2D orthographic projection used by the HUD/menus."""
    return Mat4.orthogonal_projection(0, max(1, width), 0, max(1, height), -8192, 8192)


def setup_fog():
    """Configure the OpenGL fog properties.

    The fog state below is legacy fixed-function GL1 state. It is accepted
    by compatibility-profile contexts but rejected by core-profile contexts
    (where the game's #version 330 shaders do their own shading anyway), so
    every call is guarded and failures are non-fatal.
    """
    try:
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
    except Exception as exc:  # noqa: BLE001 - core profile: legacy fog unavailable
        print('setup_fog skipped (legacy GL fog unavailable): %r' % (exc,),
              flush=True)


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


class BlockGroup(Group):
    """A Group for all 3D elements, such as Blocks.

    This Group binds the block texture, activates the shared default shader
    program and uploads the 3D camera matrices into the ``WindowBlock`` UBO
    that pyglet 2 shaders read. When the group is left, the window's 2D
    orthographic matrices are restored so the HUD and menus keep rendering in
    screen space.
    """

    def __init__(self, window, texture, program, order=0, parent=None):
        super().__init__(order=order, parent=parent)
        self.window = window
        self.texture = texture
        self.program = program
        self.rotation = (0.0, 0.0)
        self.position = (0.0, 0.0, 0.0)
        # Matrices to restore after the 3D pass (the window's 2D defaults).
        self._saved_projection = None
        self._saved_view = None

    def _aspect(self):
        width, height = self.window.get_framebuffer_size()
        return width / float(max(1, height))

    def set_state(self):
        # Activate the shader that owns the world vertex lists.
        self.program.use()

        # Bind the block atlas to texture unit 0 (the shader sampler defaults
        # to unit 0). Shader sampling does not need the legacy
        # glEnable(GL_TEXTURE_2D) cap, which is an invalid enum on core
        # profile contexts and would make pyglet raise a GLException.
        glActiveTexture(GL_TEXTURE0)
        glBindTexture(self.texture.target, self.texture.id)
        # Crisp pixel-art filtering for the atlas.
        glTexParameteri(self.texture.target, GL_TEXTURE_MIN_FILTER, GL_NEAREST)
        glTexParameteri(self.texture.target, GL_TEXTURE_MAG_FILTER, GL_NEAREST)

        glEnable(GL_DEPTH_TEST)
        width, height = self.window.get_framebuffer_size()
        glViewport(0, 0, width, height)

        # Remember the current (2D) matrices, then install the 3D camera. The
        # Window properties upload into the shared WindowBlock UBO at binding
        # point 0, which every default/layout shader declares.
        self._saved_projection = self.window.projection
        self._saved_view = self.window.view
        projection, view = camera_matrices(
            self.position, self.rotation, self._aspect())
        self.window.projection = projection
        self.window.view = view

    def unset_state(self):
        # Restore the 2D screen-space matrices for the HUD / labels.
        width, height = self.window.get_framebuffer_size()
        glViewport(0, 0, width, height)
        if self._saved_projection is not None:
            self.window.projection = self._saved_projection
        else:
            self.window.projection = ortho_2d_matrix(
                *self.window.get_size())
        if self._saved_view is not None:
            self.window.view = self._saved_view
        else:
            self.window.view = Mat4()

        glDisable(GL_DEPTH_TEST)
        self.program.stop()

    def __hash__(self):
        return hash((self.texture.target, self.texture.id, self.order, self.parent,
                     id(self.program)))

    def __eq__(self, other):
        return (self.__class__ is other.__class__ and
                self.texture.target == other.texture.target and
                self.texture.id == other.texture.id and
                self.order == other.order and
                self.parent == other.parent and
                self.program is other.program)

    def __repr__(self):
        return '%s(id=%d)' % (self.__class__.__name__, self.texture.id)
