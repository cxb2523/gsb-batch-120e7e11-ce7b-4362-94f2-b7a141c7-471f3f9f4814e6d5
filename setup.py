#!/usr/bin/python3

from setuptools import setup

setup(
    name='TerraCraft',
    version='0.2.1',
    packages=['game', 'libs'],
    install_requires=['pyglet==2.1.19'],
    python_requires='>=3.13',
    url='https://github.com/RetroFloppy77/TerraCraft',
    license='GPL-3.0-or-later',
    author='Stefano Peris a.k.a. XenonCoder',
    author_email='stefanoperis.github@gmail.com',
    description='Voxel engine written in Python 3 + Pyglet.',
)
