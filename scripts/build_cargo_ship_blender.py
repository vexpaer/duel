#!/usr/bin/env python3
"""
Blender generator for photorealistic CS2 Cargo Ship (运输船) 3D assets:
  1. cargo_container_closed.glb  (unit 1x1x1m w/ true 3D corrugated ribs, ISO castings & doors)
  2. cargo_container_tunnel.glb  (hollow walk-through 3.6x2.8x11.2m container w/ open doors)
  3. cargo_ship_env.glb          (flared hull, 4-deck white bridge, 2 overhead gantry arches,
                                  stair/catwalk rails, 3D yellow ladders, port quay & cranes)

Coordinates match packages/presets/src/maps/cargoShip.ts to the millimeter via:
  Three.js (tx, ty, tz) -> Blender (tx, -tz, ty) -> glTF (+gx, +gy, +gz)
Run: blender --background --python scripts/build_cargo_ship_blender.py
"""

from __future__ import annotations

import math
import os
from pathlib import Path
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT = REPO_ROOT / "packages" / "client" / "public" / "models" / "props"
OUT.mkdir(parents=True, exist_ok=True)


def reset() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def mat(name: str, rgb: tuple[float, float, float], rough=0.55, metallic=0.25, emissive=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metallic
    if emissive:
        if "Emission Color" in b.inputs:
            b.inputs["Emission Color"].default_value = (*emissive, 1.0)
        elif "Emission" in b.inputs:
            b.inputs["Emission"].default_value = (*emissive, 1.0)
        if "Emission Strength" in b.inputs:
            b.inputs["Emission Strength"].default_value = 3.5
    return m


def add_box_tx(name, x0, x1, y0, y1, z0, z1, m, bevel=0.0, rot=(0, 0, 0)):
    cx = 0.5 * (x0 + x1)
    cy = -0.5 * (z0 + z1)
    cz = 0.5 * (y0 + y1)
    sx = max(0.002, abs(x1 - x0))
    sy = max(0.002, abs(z1 - z0))
    sz = max(0.002, abs(y1 - y0))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    o = bpy.context.active_object
    o.name = name
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = Euler([math.radians(a) for a in rot])
    o.data.materials.append(m)
    if bevel > 0:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width = bevel
        b.segments = 2
        b.limit_method = "ANGLE"
    return o


def add_cyl_tx(name, tx, ty, tz, r, length, m, axis="Y", verts=14):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=length, vertices=verts, location=(tx, -tz, ty))
    o = bpy.context.active_object
    o.name = name
    if axis == "X":
        o.rotation_euler = Euler((0, math.radians(90), 0))
    elif axis == "Z":
        o.rotation_euler = Euler((math.radians(90), 0, 0))
    o.data.materials.append(m)
    return o


def add_seg_cyl_tx(name, a_tx, b_tx, r, m, verts=10):
    a = Vector((a_tx[0], -a_tx[2], a_tx[1]))
    b = Vector((b_tx[0], -b_tx[2], b_tx[1]))
    d = b - a
    L = max(0.002, d.length)
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=L, vertices=verts, location=(a + b) * 0.5)
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    o.data.materials.append(m)
    return o


def apply_modifiers_and_join(objs, name, smooth_angle=42.0):
    objs = [o for o in objs if o and o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    for o in objs:
        bpy.context.view_layer.objects.active = o
        for md in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    me = o.data
    for p in me.polygons:
        p.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(me)
    ang = math.radians(smooth_angle)
    for e in bm.edges:
        lf = e.link_faces
        e.smooth = len(lf) == 2 and e.calc_face_angle(0) < ang
    bm.to_mesh(me)
    bm.free()
    return o


def world_box_uv(o, tex_scale=0.35):
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            p = l.vert.co
            u, v = ((p.y, p.z), (p.x, p.z), (p.x, p.y))[ax]
            l[uv].uv = (u * tex_scale, v * tex_scale)
    bm.to_mesh(me)
    bm.free()


def export_glb(path: Path) -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_lights=False,
        export_cameras=False,
        export_animations=False,
        export_extras=True,
        export_image_format="NONE",
    )
    print(f"Exported {path.name} ({path.stat().st_size / 1024:.1f} KB)")


def build_corrugated_panel(
    name: str,
    width_start: float,
    width_end: float,
    z_bot: float,
    z_top: float,
    depth_in: float,
    depth_out: float,
    fixed_x: float,
    face_sign: int,
    ribs: int,
    m,
    u_invert: bool = False,
):
    """
    Create true 3D corrugated steel wall along Blender Y (from width_start..width_end)
    and Z (z_bot..z_top) at Blender X = fixed_x, facing face_sign (+1 or -1 X).
    Maps crisp 0..1 UVs across width (U) and height (V) for photographic container texture!
    """
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    n_steps = ribs * 4
    L = width_end - width_start
    verts_bot = []
    verts_top = []
    us = []

    for i in range(n_steps + 1):
        u = i / n_steps
        y = width_start + u * L
        phase = (i % 4)
        # Trapezoidal corrugation profile
        if phase in (0, 3):
            x = fixed_x + face_sign * depth_in
        else:
            x = fixed_x + face_sign * depth_out
        vb = bm.verts.new((x, y, z_bot))
        vt = bm.verts.new((x, y, z_top))
        verts_bot.append(vb)
        verts_top.append(vt)
        us.append(1.0 - u if u_invert else u)

    for i in range(n_steps):
        if face_sign > 0:
            f = bm.faces.new((verts_bot[i], verts_bot[i + 1], verts_top[i + 1], verts_top[i]))
            uv_coords = [(us[i], 0.0), (us[i + 1], 0.0), (us[i + 1], 1.0), (us[i], 1.0)]
        else:
            f = bm.faces.new((verts_bot[i + 1], verts_bot[i], verts_top[i], verts_top[i + 1]))
            uv_coords = [(us[i + 1], 0.0), (us[i], 0.0), (us[i], 1.0), (us[i + 1], 1.0)]
        f.smooth = False
        for loop, uvc in zip(f.loops, uv_coords):
            loop[uv].uv = uvc

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def build_uv_quad_end(name, y_pos, x0, x1, z0, z1, face_y_sign, m):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    v0 = bm.verts.new((x0, y_pos, z0))
    v1 = bm.verts.new((x1, y_pos, z0))
    v2 = bm.verts.new((x1, y_pos, z1))
    v3 = bm.verts.new((x0, y_pos, z1))
    if face_y_sign < 0:
        f = bm.faces.new((v0, v1, v2, v3))
        uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
    else:
        f = bm.faces.new((v1, v0, v3, v2))
        uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for l, c in zip(f.loops, uvs):
        l[uv].uv = c
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    return o


# ==============================================================================
# 1. UNIT CLOSED SHIPPING CONTAINER (1 x 1 x 1m) w/ 3D RIBS, CASTINGS & DOORS
# ==============================================================================

def build_closed_container() -> None:
    reset()
    m_side = mat("container_side", (0.7, 0.2, 0.2), rough=0.58, metallic=0.35)
    m_roof = mat("container_roof", (0.65, 0.18, 0.18), rough=0.62, metallic=0.32)
    m_frame = mat("container_frame", (0.55, 0.16, 0.16), rough=0.52, metallic=0.45)
    m_doors = mat("container_doors", (0.62, 0.64, 0.66), rough=0.54, metallic=0.40)
    m_hw = mat("container_hardware", (0.68, 0.70, 0.72), rough=0.32, metallic=0.88)

    parts = []
    # Side corrugated walls (East +X & West -X, indented nicely inside corner frames)
    parts.append(build_corrugated_panel("side_e", -0.46, 0.46, 0.05, 0.95, -0.024, 0.0, 0.5, +1, 20, m_side, False))
    parts.append(build_corrugated_panel("side_w", -0.46, 0.46, 0.05, 0.95, -0.024, 0.0, -0.5, -1, 20, m_side, True))

    # Recessed Door End Panels at Y = ±0.48
    for sy in (-1, 1):
        y_p = sy * 0.482
        parts.append(build_uv_quad_end(f"doors_{sy}", y_p, -0.46, 0.46, 0.05, 0.95, sy, m_doors))
        # Center gasket bar
        parts.append(add_box_tx(f"gasket_{sy}", -0.012, 0.012, 0.05, 0.95, -y_p - 0.01, -y_p + 0.01, m_hw))
        # 4 Vertical Galvanized Locking Rods + Cam Keepers + Latches
        for rx in (-0.31, -0.14, 0.14, 0.31):
            parts.append(add_cyl_tx(f"rod_{sy}_{rx:.2f}", rx, 0.50, -y_p - sy * 0.012, 0.009, 0.91, m_hw, axis="Y", verts=10))
            for bz in (0.10, 0.50, 0.90):
                parts.append(add_box_tx(f"bracket_{sy}_{rx:.2f}_{bz}", rx - 0.020, rx + 0.020, bz - 0.020, bz + 0.020, -y_p - 0.016, -y_p + 0.016, m_hw))
            parts.append(add_box_tx(f"latch_{sy}_{rx:.2f}", rx - 0.065, rx + 0.010, 0.25, 0.29, -y_p - 0.018, -y_p + 0.018, m_hw))

    # Corrugated Roof Slab (UV 0..1 across X/Y)
    roof_bm = bmesh.new()
    uv_l = roof_bm.loops.layers.uv.verify()
    ribs = 18
    steps = ribs * 4
    r_prev = []
    for i in range(steps + 1):
        v = i / steps
        y = -0.46 + v * 0.92
        z = 0.980 if (i % 4 in (0, 3)) else 1.000
        vl = roof_bm.verts.new((-0.46, y, z))
        vr = roof_bm.verts.new((0.46, y, z))
        if i > 0:
            pl, pr, pv = r_prev
            f = roof_bm.faces.new((pl, pr, vr, vl))
            f.smooth = False
            for l, c in zip(f.loops, [(0, pv), (1, pv), (1, v), (0, v)]):
                l[uv_l].uv = c
        r_prev = (vl, vr, v)
    rmesh = bpy.data.meshes.new("roof")
    roof_bm.to_mesh(rmesh)
    roof_bm.free()
    ro = bpy.data.objects.new("roof", rmesh)
    bpy.context.collection.objects.link(ro)
    ro.data.materials.append(m_roof)
    parts.append(ro)

    # Bottom Cap (floor underside)
    parts.append(add_box_tx("bottom", -0.50, 0.50, 0.0, 0.055, -0.50, 0.50, m_frame))

    # Perimeter Structural Frame Rails & Corner Posts
    for sx in (-1, 1):
        # Corner posts
        for sz in (-1, 1):
            x0, x1 = (sx * 0.5 - 0.042, sx * 0.5) if sx > 0 else (-0.5, -0.5 + 0.042)
            z0, z1 = (sz * 0.5 - 0.042, sz * 0.5) if sz > 0 else (-0.5, -0.5 + 0.042)
            parts.append(add_box_tx(f"post_{sx}_{sz}", x0, x1, 0.0, 1.0, z0, z1, m_frame))
            # Top & bottom ISO twist-lock corner castings
            cx0, cx1 = (0.445, 0.506) if sx > 0 else (-0.506, -0.445)
            cz0, cz1 = (0.445, 0.506) if sz > 0 else (-0.506, -0.445)
            parts.append(add_box_tx(f"cast_bot_{sx}_{sz}", cx0, cx1, -0.002, 0.068, cz0, cz1, m_hw, bevel=0.004))
            parts.append(add_box_tx(f"cast_top_{sx}_{sz}", cx0, cx1, 0.932, 1.004, cz0, cz1, m_hw, bevel=0.004))
        # Side longitudinal top/bottom beams
        x0, x1 = (0.456, 0.502) if sx > 0 else (-0.502, -0.456)
        parts.append(add_box_tx(f"side_top_{sx}", x0, x1, 0.942, 1.000, -0.46, 0.46, m_frame))
        parts.append(add_box_tx(f"side_bot_{sx}", x0, x1, 0.000, 0.056, -0.46, 0.46, m_frame))

    # End header & sill beams
    for sy in (-1, 1):
        z0, z1 = (0.456, 0.502) if sy > 0 else (-0.502, -0.456)
        parts.append(add_box_tx(f"end_top_{sy}", -0.46, 0.46, 0.942, 1.000, z0, z1, m_frame))
        parts.append(add_box_tx(f"end_bot_{sy}", -0.46, 0.46, 0.000, 0.056, z0, z1, m_frame))

    joined = apply_modifiers_and_join(parts, "CargoContainerClosed")
    export_glb(OUT / "cargo_container_closed.glb")


# ==============================================================================
# 2. WALK-THROUGH BLUE CONTAINER TUNNEL (3.6 x 2.8 x 11.2m) w/ OPEN DOORS
# ==============================================================================

def build_tunnel_container() -> None:
    reset()
    m_side = mat("container_side", (0.14, 0.34, 0.62), rough=0.58, metallic=0.35)
    m_roof = mat("container_roof", (0.12, 0.30, 0.55), rough=0.62, metallic=0.32)
    m_frame = mat("container_frame", (0.10, 0.25, 0.46), rough=0.52, metallic=0.45)
    m_doors = mat("container_doors", (0.62, 0.64, 0.66), rough=0.54, metallic=0.40)
    m_hw = mat("container_hardware", (0.68, 0.70, 0.72), rough=0.32, metallic=0.88)

    W2, H, L2 = 1.80, 2.80, 5.60
    WT = 0.24
    parts = []

    # West outer + West inner corrugated steel walls (-W2 .. -W2 + WT)
    parts.append(build_corrugated_panel("w_out", -L2 + 0.16, L2 - 0.16, 0.14, H - 0.14, -0.045, 0.0, -W2, -1, 34, m_side, True))
    parts.append(build_corrugated_panel("w_in", -L2 + 0.16, L2 - 0.16, 0.14, H - 0.14, -0.045, 0.0, -W2 + WT, +1, 34, m_side, False))
    # East outer + East inner corrugated steel walls (W2 - WT .. W2)
    parts.append(build_corrugated_panel("e_out", -L2 + 0.16, L2 - 0.16, 0.14, H - 0.14, -0.045, 0.0, W2, +1, 34, m_side, False))
    parts.append(build_corrugated_panel("e_in", -L2 + 0.16, L2 - 0.16, 0.14, H - 0.14, -0.045, 0.0, W2 - WT, -1, 34, m_side, True))

    # Solid wall cores & roof slab matching collision bounds exactly
    parts.append(add_box_tx("wall_w_core", -W2 + 0.05, -W2 + WT - 0.05, 0.0, H, -L2, L2, m_frame))
    parts.append(add_box_tx("wall_e_core", W2 - WT + 0.05, W2 - 0.05, 0.0, H, -L2, L2, m_frame))
    parts.append(add_box_tx("roof_slab", -W2, W2, H - 0.22, H, -L2, L2, m_roof))
    # Interior steel ceiling joists every 1.4m
    for zj in (-4.2, -2.8, -1.4, 0.0, 1.4, 2.8, 4.2):
        parts.append(add_box_tx(f"joist_{zj}", -W2 + WT, W2 - WT, H - 0.25, H - 0.20, zj - 0.04, zj + 0.04, m_frame))

    # Corner Columns & Header/Sill Beams & ISO Castings
    for sx in (-1, 1):
        for sz in (-1, 1):
            px0, px1 = (sx * W2 - 0.18, sx * W2) if sx > 0 else (-W2, -W2 + 0.18)
            pz0, pz1 = (sz * L2 - 0.18, sz * L2) if sz > 0 else (-L2, -L2 + 0.18)
            parts.append(add_box_tx(f"col_{sx}_{sz}", px0, px1, 0.0, H, pz0, pz1, m_frame))
            parts.append(add_box_tx(f"cast_t_{sx}_{sz}", px0 - 0.02, px1 + 0.02, H - 0.18, H + 0.01, pz0 - 0.02, pz1 + 0.02, m_hw, bevel=0.012))
            parts.append(add_box_tx(f"cast_b_{sx}_{sz}", px0 - 0.02, px1 + 0.02, 0.0, 0.18, pz0 - 0.02, pz1 + 0.02, m_hw, bevel=0.012))
    for sz in (-1, 1):
        pz0, pz1 = (sz * L2 - 0.16, sz * L2) if sz > 0 else (-L2, -L2 + 0.16)
        parts.append(add_box_tx(f"header_{sz}", -W2, W2, H - 0.22, H, pz0, pz1, m_frame))
        # Swung-back Open Cargo Doors folded flush alongside West/East exteriors!
        for sx in (-1, 1):
            door_z0 = sz * (L2 - 1.72) if sz > 0 else -L2 + 0.04
            door_z1 = sz * L2 - 0.04 if sz > 0 else -L2 + 1.72
            dx0, dx1 = (W2 + 0.01, W2 + 0.06) if sx > 0 else (-W2 - 0.06, -W2 - 0.01)
            parts.append(add_box_tx(f"opendoor_{sz}_{sx}", dx0, dx1, 0.08, H - 0.18, door_z0, door_z1, m_doors, bevel=0.01))
            parts.append(add_cyl_tx(f"openrod_{sz}_{sx}", sx * (W2 + 0.07), H * 0.5, 0.5 * (door_z0 + door_z1), 0.018, H - 0.35, m_hw, axis="Y", verts=10))

    applied = apply_modifiers_and_join(parts, "CargoContainerTunnel")
    # Re-ensure world_box_uv on frame & hardware only so corrugated side UVs stay 0..1!
    export_glb(OUT / "cargo_container_tunnel.glb")


# ==============================================================================
# 3. CARGO SHIP FULL ARCHITECTURAL ENVIRONMENT (HULL, BRIDGE, ARCHES, CRANES)
# ==============================================================================

def build_cargo_ship_env() -> None:
    reset()
    m_hull_navy = mat("hull_navy", (0.11, 0.16, 0.21), rough=0.58, metallic=0.60)
    m_hull_red = mat("hull_antifoul", (0.48, 0.12, 0.10), rough=0.65, metallic=0.28)
    m_steel_dark = mat("steel_dark", (0.14, 0.17, 0.21), rough=0.44, metallic=0.78)
    m_steel_light = mat("steel_galv", (0.58, 0.62, 0.66), rough=0.35, metallic=0.85)
    m_white = mat("white_bulkhead", (0.86, 0.89, 0.92), rough=0.46, metallic=0.14)
    m_glass = mat("bridge_glass", (0.05, 0.14, 0.22), rough=0.08, metallic=0.35)
    m_orange = mat("safety_orange", (0.90, 0.34, 0.04), rough=0.38, metallic=0.14)
    m_yellow = mat("safety_yellow", (0.86, 0.62, 0.08), rough=0.40, metallic=0.45)
    m_ochre = mat("crane_ochre", (0.74, 0.44, 0.08), rough=0.48, metallic=0.50)
    m_quay = mat("concrete_quay", (0.46, 0.49, 0.53), rough=0.90, metallic=0.05)
    m_funnel_red = mat("funnel_red", (0.72, 0.11, 0.11), rough=0.52, metallic=0.22)
    m_lamp_glow = mat("lamp_emissive", (1.0, 0.96, 0.88), rough=0.1, emissive=(1.0, 0.95, 0.82))

    parts = []

    # 1. Freighter Hull (Main hull + flared bow + red waterline boot)
    parts.append(add_box_tx("hull_mid_navy", -14.7, 14.7, -1.65, -0.02, -28.0, 40.5, m_hull_navy))
    parts.append(add_box_tx("hull_mid_red", -14.5, 14.5, -4.4, -1.65, -28.5, 40.2, m_hull_red))
    # Tapered bow nose segments (-28 .. -39)
    parts.append(add_box_tx("bow_1", -12.6, 12.6, -2.8, 0.65, -33.5, -28.0, m_hull_navy))
    parts.append(add_box_tx("bow_2", -8.8, 8.8, -3.2, 1.35, -37.2, -33.5, m_hull_navy))
    parts.append(add_box_tx("bow_3", -4.2, 4.2, -3.5, 1.95, -40.5, -37.2, m_hull_navy))
    parts.append(add_box_tx("bow_red", -9.5, 9.5, -4.4, -1.65, -36.5, -28.5, m_hull_red))
    # Twin bow anchors
    for sx in (-1, 1):
        parts.append(add_box_tx(f"anchor_{sx}", sx * 12.7 - 0.4, sx * 12.7 + 0.4, -0.45, 0.55, -29.8, -28.9, m_steel_dark, bevel=0.04))

    # 2. Bulwark Interior Vertical Steel Stiffeners + Top Cap Rail (matches bulwark x=±13.5..±14.2)
    for sx in (-1, 1):
        cap_x0, cap_x1 = (13.45, 14.25) if sx > 0 else (-14.25, -13.45)
        parts.append(add_box_tx(f"bulwark_cap_{sx}", cap_x0, cap_x1, 1.45, 1.54, -26.2, 26.2, m_steel_light, bevel=0.015))
        for i in range(21):
            zr = -25.0 + i * 2.5
            rx0, rx1 = (13.28, 13.52) if sx > 0 else (-13.52, -13.28)
            parts.append(add_box_tx(f"rib_{sx}_{i}", rx0, rx1, 0.02, 1.44, zr - 0.08, zr + 0.08, m_hull_navy))
        # Deck Mooring Bollards + Ropes along edge
        for zb in (-22.0, -9.0, 9.0, 22.0):
            bx = sx * 13.85
            parts.append(add_cyl_tx(f"bol_a_{sx}_{zb}", bx, 1.72, zb - 0.22, 0.14, 0.46, m_steel_dark, axis="Y", verts=12))
            parts.append(add_cyl_tx(f"bol_b_{sx}_{zb}", bx, 1.72, zb + 0.22, 0.14, 0.46, m_steel_dark, axis="Y", verts=12))

    # 3. TWO ICONIC OVERHEAD CARGO-SHIP GANTRY BRIDGE ARCHES (z = -10.5 and z = +10.5)
    for idx_a, za in enumerate((-10.5, 10.5)):
        # Outer splayed portal columns rising from gunwales outside catwalk path (x = ±14.2 -> ±13.6)
        for sx in (-1, 1):
            parts.append(add_seg_cyl_tx(f"arch_{idx_a}_col1_{sx}", (sx * 14.3, 0.0, za - 0.55), (sx * 13.6, 8.8, za - 0.45), 0.22, m_steel_dark, verts=12))
            parts.append(add_seg_cyl_tx(f"arch_{idx_a}_col2_{sx}", (sx * 14.3, 0.0, za + 0.55), (sx * 13.6, 8.8, za + 0.45), 0.22, m_steel_dark, verts=12))
            # Diagonal knee braces
            parts.append(add_seg_cyl_tx(f"arch_{idx_a}_knee_{sx}", (sx * 13.7, 6.4, za), (sx * 10.4, 8.4, za), 0.14, m_steel_dark, verts=10))
            parts.append(add_box_tx(f"arch_{idx_a}_cap_{sx}", sx * 13.3, sx * 14.0, 8.2, 9.3, za - 0.65, za + 0.65, m_steel_light, bevel=0.03))
        # Overhead Dual Box Girder Beams + Warren Cross Trusses spanning deck (-13.6 .. +13.6, y = 8.4..9.45)
        parts.append(add_box_tx(f"arch_{idx_a}_beam_top", -13.9, 13.9, 9.20, 9.52, za - 0.58, za + 0.58, m_steel_dark, bevel=0.03))
        parts.append(add_box_tx(f"arch_{idx_a}_beam_bot", -13.8, 13.8, 8.28, 8.55, za - 0.52, za + 0.52, m_steel_dark, bevel=0.03))
        parts.append(add_box_tx(f"arch_{idx_a}_rail", -13.5, 13.5, 9.52, 10.35, za + 0.54, za + 0.60, m_steel_light))
        for xs in range(-12, 13, 3):
            parts.append(add_seg_cyl_tx(f"arch_{idx_a}_t1_{xs}", (xs - 1.5, 8.45, za - 0.42), (xs, 9.30, za - 0.42), 0.08, m_steel_light, verts=8))
            parts.append(add_seg_cyl_tx(f"arch_{idx_a}_t2_{xs}", (xs, 9.30, za - 0.42), (xs + 1.5, 8.45, za - 0.42), 0.08, m_steel_light, verts=8))
            parts.append(add_seg_cyl_tx(f"arch_{idx_a}_t3_{xs}", (xs - 1.5, 8.45, za + 0.42), (xs, 9.30, za + 0.42), 0.08, m_steel_light, verts=8))
        # Overhead Deck Floodlights angled toward mid
        for xl in (-7.0, 0.0, 7.0):
            parts.append(add_box_tx(f"arch_{idx_a}_lamp_h_{xl}", xl - 0.35, xl + 0.35, 8.05, 8.32, za - 0.25, za + 0.25, m_steel_dark, bevel=0.02))
            parts.append(add_box_tx(f"arch_{idx_a}_lamp_g_{xl}", xl - 0.28, xl + 0.28, 7.98, 8.06, za - 0.16, za + 0.16, m_lamp_glow))

    # 4. Catwalk Safety Tubular Handrails + Stair Stringers (never blocking gameplay walkways)
    for sx in (-1, 1):
        rx = sx * 11.42
        # Handrails matching catwalk_rail_* spans [-17.5..-7.5] and [7.5..17.5]
        for seg_idx, (z0, z1) in enumerate(((-17.5, -7.5), (7.5, 17.5))):
            parts.append(add_cyl_tx(f"cw_rail_top_{sx}_{seg_idx}", rx, 3.22, 0.5 * (z0 + z1), 0.032, z1 - z0, m_steel_light, axis="Z", verts=8))
            parts.append(add_cyl_tx(f"cw_rail_mid_{sx}_{seg_idx}", rx, 2.75, 0.5 * (z0 + z1), 0.025, z1 - z0, m_steel_light, axis="Z", verts=8))
            for k in range(5):
                zp = z0 + k * ((z1 - z0) / 4.0)
                parts.append(add_cyl_tx(f"cw_post_{sx}_{seg_idx}_{k}", rx, 2.70, zp, 0.034, 1.10, m_steel_dark, axis="Y", verts=8))
        # Stair handrails for stair_wt/et (z 22.6 -> 19.0) & stair_wct/ect (z -22.6 -> -19.0)
        for st_z0, st_z1 in ((22.6, 19.0), (-22.6, -19.0)):
            parts.append(add_seg_cyl_tx(f"st_hr_{sx}_{st_z0}", (sx * 11.38, 1.05, st_z0), (sx * 11.38, 3.18, st_z1), 0.032, m_steel_light, verts=8))
            parts.append(add_seg_cyl_tx(f"st_hl_{sx}_{st_z0}", (sx * 13.42, 1.05, st_z0), (sx * 13.42, 3.18, st_z1), 0.032, m_steel_light, verts=8))
            parts.append(add_seg_cyl_tx(f"st_post1_{sx}_{st_z0}", (sx * 11.38, 0.0, st_z0), (sx * 11.38, 1.08, st_z0), 0.034, m_steel_dark, verts=8))
            parts.append(add_seg_cyl_tx(f"st_post2_{sx}_{st_z0}", (sx * 13.42, 0.0, st_z0), (sx * 13.42, 1.08, st_z0), 0.034, m_steel_dark, verts=8))

    # 5. Three Authentic 3D Yellow Industrial Container Ladders (with round rungs & roof loops!)
    ladders = [
        ("lad_mid_t", 1.44, 8.06, 8.74, +1),
        ("lad_mid_ct", -1.44, -8.74, -8.06, -1),
        ("lad_east_mid", 8.24, -0.36, 0.36, +1),
    ]
    for lname, lx, lz0, lz1, ldir in ladders:
        parts.append(add_cyl_tx(f"{lname}_rail_a", lx + ldir * 0.04, 1.48, lz0, 0.022, 2.96, m_yellow, axis="Y", verts=10))
        parts.append(add_cyl_tx(f"{lname}_rail_b", lx + ldir * 0.04, 1.48, lz1, 0.022, 2.96, m_yellow, axis="Y", verts=10))
        for r in range(11):
            ry = 0.22 + r * 0.25
            parts.append(add_cyl_tx(f"{lname}_rung_{r}", lx + ldir * 0.04, ry, 0.5 * (lz0 + lz1), 0.016, lz1 - lz0, m_yellow, axis="Z", verts=8))
            if r in (1, 5, 9):
                for lz in (lz0, lz1):
                    parts.append(add_box_tx(f"{lname}_brk_{r}_{lz}", lx - 0.08, lx + 0.08, ry - 0.03, ry + 0.03, lz - 0.03, lz + 0.03, m_steel_dark))

    # 6. Stern 4-Deck White Steel Bridge Superstructure (z = 26.5..41.0)
    parts.append(add_box_tx("bridge_d1", -14.0, 14.0, 0.0, 3.6, 26.5, 40.5, m_white))
    parts.append(add_box_tx("bridge_d2", -12.6, 12.6, 3.6, 6.8, 27.6, 39.2, m_white))
    parts.append(add_box_tx("bridge_d3", -11.4, 11.4, 6.8, 9.8, 28.4, 38.0, m_white))
    parts.append(add_box_tx("bridge_house", -16.2, 16.2, 9.8, 12.6, 27.2, 34.8, m_white, bevel=0.05))
    parts.append(add_box_tx("bridge_roof", -16.5, 16.5, 12.5, 13.0, 26.9, 35.1, m_steel_dark))
    # Bridge Panoramic Tinted Windows + Steel Mullions
    parts.append(add_box_tx("bridge_win_pan", -10.8, 10.8, 10.65, 12.05, 27.08, 27.25, m_glass))
    for wx in range(-10, 11, 2):
        parts.append(add_box_tx(f"mullion_{wx}", wx - 0.08, wx + 0.08, 10.6, 12.15, 27.02, 27.28, m_white))
    for fl, fy in enumerate((1.5, 4.7, 7.8)):
        for wp in range(-10, 11, 2):
            if wp == 0:
                continue
            parts.append(add_box_tx(f"porthole_{fl}_{wp}", wp - 0.42, wp + 0.42, fy, fy + 0.85, 26.40 if fl == 0 else (27.50 if fl == 1 else 28.30), 26.60 if fl == 0 else (27.70 if fl == 1 else 28.50), m_glass))
    # Funnel Smokestack + Radar Mast
    parts.append(add_box_tx("funnel_base", -2.6, 2.6, 12.8, 17.6, 35.4, 39.2, m_funnel_red, rot=(6, 0, 0)))
    parts.append(add_box_tx("funnel_top", -2.7, 2.7, 17.0, 18.6, 35.5, 39.3, m_steel_dark, rot=(6, 0, 0)))
    parts.append(add_cyl_tx("radar_mast", 0.0, 15.8, 30.8, 0.24, 6.2, m_white, axis="Y", verts=12))
    parts.append(add_box_tx("radar_yard", -2.8, 2.8, 17.2, 17.5, 30.6, 31.0, m_white))
    # Twin Orange Enclosed Lifeboats on Port & Starboard Stern Davits
    for sx in (-1, 1):
        parts.append(add_cyl_tx(f"davit_a_{sx}", sx * 14.3, 4.6, 31.0, 0.14, 2.6, m_steel_light, axis="Y", verts=10))
        parts.append(add_cyl_tx(f"davit_b_{sx}", sx * 14.3, 4.6, 34.4, 0.14, 2.6, m_steel_light, axis="Y", verts=10))
        parts.append(add_box_tx(f"lifeboat_{sx}", sx * 14.9 - 0.95, sx * 14.9 + 0.95, 3.8, 5.5, 30.2, 35.2, m_orange, bevel=0.35))

    # 7. Harbor Concrete Quays & Towering Gantry Cranes
    for sx in (-1, 1):
        qx0, qx1 = (24.0, 56.0) if sx > 0 else (-56.0, -24.0)
        parts.append(add_box_tx(f"quay_{sx}", qx0, qx1, -2.5, 1.4, -75.0, 75.0, m_quay))
        # Gantry Cranes at x = ±26, z = ±14
        cx = sx * 27.5
        cz = sx * 13.0
        for lz in (-5.5, 5.5):
            parts.append(add_box_tx(f"crane_leg_in_{sx}_{lz}", cx - 3.6, cx - 2.4, 1.4, 26.5, cz + lz - 0.65, cz + lz + 0.65, m_ochre, bevel=0.05))
            parts.append(add_box_tx(f"crane_leg_out_{sx}_{lz}", cx + 4.4, cx + 5.6, 1.4, 26.5, cz + lz - 0.65, cz + lz + 0.65, m_ochre, bevel=0.05))
        # Horizontal boom overhanging ship edge
        bx0, bx1 = (sx * 16.0 - 9.0, sx * 36.0 + 9.0) if sx > 0 else (-36.0 - 9.0, -16.0 + 9.0)
        parts.append(add_box_tx(f"crane_boom_{sx}", min(bx0, bx1), max(bx0, bx1), 24.5, 26.3, cz - 2.2, cz + 2.2, m_ochre, bevel=0.06))
        parts.append(add_box_tx(f"crane_cab_{sx}", cx - 2.2, cx + 2.2, 22.0, 24.5, cz - 1.5, cz + 1.5, m_white))
        # Distant pier container stacks (varied silhouette colors)
        for ci, (c_col, cz_off, cy_h) in enumerate(((m_hull_red, -22.0, 5.4), (m_hull_navy, -11.0, 8.1), (m_ochre, 22.0, 5.4))):
            parts.append(add_box_tx(f"pier_cont_{sx}_{ci}", sx * 36.0 - 2.0, sx * 36.0 + 2.0, 1.4, 1.4 + cy_h, cz_off - 5.5, cz_off + 5.5, c_col))

    joined = apply_modifiers_and_join(parts, "CargoShipEnv")
    world_box_uv(joined, tex_scale=0.35)

    # Separate RadarSpinner object cleanly positioned on top of radar_mast
    reset_spinner = add_box_tx("RadarBar", -1.9, 1.9, 19.05, 19.35, 30.65, 30.95, m_white, bevel=0.02)
    world_box_uv(reset_spinner, tex_scale=0.5)

    export_glb(OUT / "cargo_ship_env.glb")


def main() -> None:
    build_closed_container()
    build_tunnel_container()
    build_cargo_ship_env()
    print("All Cargo Ship Blender GLBs exported successfully!")


if __name__ == "__main__":
    main()
