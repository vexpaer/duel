#!/usr/bin/env python3
"""
Procedural AAA CS2 first-person weapons & grenades + anatomical gloved hands.
Follows the exact coordinate system, node contract, UV projection, bevel edge-wear,
and material naming of MIT StarKnightt/counter-strike-in-browser tools/build_weapons.py.

Run: blender --background --python scripts/build_cs2_weapons_blender.py

Blender space: +Y = barrel forward (exports glTF -Z), +Z = up (glTF +Y), +X = right.
Origin = trigger / grip anchor.
Named nodes: HandR, ArmR, HandL, ArmL, Muzzle, Eject, Mag, Bolt, Silencer, Pump, Pin, ScopeLens.
Materials: gun_steel, gun_steel_light, gun_black, gun_chrome, gun_wood, gun_bakelite,
           awp_green, gun_tan, gun_rubber, scope_glass, tritium, brass, grenade_body,
           blue_band, green_band, yellow_accent, amber_glass, cloth_rag, glove, glove_palm, sleeve.
"""

from __future__ import annotations

import math
import os
from pathlib import Path
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT = str(REPO_ROOT / "packages" / "client" / "public" / "models" / "weapons")
os.makedirs(OUT, exist_ok=True)


def reset() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for x in list(bpy.data.meshes):
        if x.users == 0:
            bpy.data.meshes.remove(x)


def mat(name: str, rgb: tuple[float, float, float], rough=0.5, metallic=0.0, emissive=None):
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
            b.inputs["Emission Strength"].default_value = 2.0
    return m


M_STEEL = mat("gun_steel", (0.045, 0.047, 0.054), rough=0.44, metallic=0.86)
M_STEEL_L = mat("gun_steel_light", (0.17, 0.17, 0.185), rough=0.48, metallic=0.86)
M_BLACK = mat("gun_black", (0.014, 0.015, 0.018), rough=0.56, metallic=0.48)
M_CHROME = mat("gun_chrome", (0.64, 0.66, 0.69), rough=0.20, metallic=0.96)
M_WOOD = mat("gun_wood", (0.19, 0.070, 0.026), rough=0.42, metallic=0.0)
M_BAKE = mat("gun_bakelite", (0.28, 0.095, 0.032), rough=0.30, metallic=0.0)
M_GREEN = mat("awp_green", (0.088, 0.120, 0.062), rough=0.60, metallic=0.05)
M_TAN = mat("gun_tan", (0.34, 0.29, 0.21), rough=0.58, metallic=0.04)
M_RUBBER = mat("gun_rubber", (0.012, 0.012, 0.014), rough=0.88, metallic=0.0)
M_GLASS = mat("scope_glass", (0.05, 0.09, 0.14), rough=0.05, metallic=0.90)
M_TRITIUM = mat("tritium", (0.15, 0.96, 0.35), rough=0.20, metallic=0.0, emissive=(0.18, 1.0, 0.40))
M_BRASS = mat("brass", (0.72, 0.55, 0.22), rough=0.32, metallic=1.0)
M_GRENADE = mat("grenade_body", (0.13, 0.18, 0.10), rough=0.58, metallic=0.35)
M_BLUE_B = mat("blue_band", (0.08, 0.36, 0.80), rough=0.45, metallic=0.15)
M_GREEN_B = mat("green_band", (0.10, 0.46, 0.18), rough=0.45, metallic=0.15)
M_YELLOW = mat("yellow_accent", (0.85, 0.62, 0.05), rough=0.38, metallic=0.08)
M_AMBER_G = mat("amber_glass", (0.30, 0.13, 0.03), rough=0.10, metallic=0.08)
M_CLOTH = mat("cloth_rag", (0.68, 0.64, 0.56), rough=0.92, metallic=0.0)

M_GLOVE = mat("glove", (0.026, 0.024, 0.022), rough=0.85, metallic=0.0)
M_GLOVE_P = mat("glove_palm", (0.018, 0.016, 0.015), rough=0.55, metallic=0.0)
M_SLEEVE = mat("sleeve", (0.075, 0.085, 0.060), rough=0.90, metallic=0.0)
M_WEARMARK = mat("_wearmark", (1.0, 0.0, 1.0))


def _finish(o, m, bevel=0.0, seg=2):
    o.data.materials.append(m)
    if bevel > 0:
        o.data.materials.append(M_WEARMARK)
        b = o.modifiers.new("bevel", "BEVEL")
        b.width = bevel
        b.segments = seg
        b.limit_method = "ANGLE"
        b.material = 1
    return o


def box(name, cx, cy, cz, sx, sy, sz, m, bevel=0.0, rot=(0, 0, 0), seg=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    o = bpy.context.active_object
    o.name = name
    o.scale = (max(0.0005, sx), max(0.0005, sy), max(0.0005, sz))
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = Euler([math.radians(a) for a in rot])
    return _finish(o, m, bevel, seg)


def cyl(name, cx, cy, cz, r, length, m, axis="Y", verts=16, r2=None, bevel=0.0, seg=2, rot=(0, 0, 0)):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=length, vertices=verts, location=(cx, cy, cz))
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=length, vertices=verts, location=(cx, cy, cz))
    o = bpy.context.active_object
    o.name = name
    if axis == "Y":
        o.rotation_euler = Euler((math.radians(-90), 0, 0))
    elif axis == "X":
        o.rotation_euler = Euler((0, math.radians(90), 0))
    if any(rot):
        e = o.rotation_euler.to_matrix() @ Euler([math.radians(a) for a in rot]).to_matrix()
        o.rotation_euler = e.to_euler()
    return _finish(o, m, bevel, seg)


def seg_cyl(name, a, b, r, m, verts=12, r2=None):
    a, b = Vector(a), Vector(b)
    d = b - a
    L = max(0.001, d.length)
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=L, vertices=verts, location=(a + b) / 2)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=L, vertices=verts, location=(a + b) / 2)
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return _finish(o, m)


def sphere(name, cx, cy, cz, r, m, sx=1, sy=1, sz=1, segs=12, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=segs, ring_count=rings, location=(cx, cy, cz))
    o = bpy.context.active_object
    o.name = name
    o.scale = (sx, sy, sz)
    return _finish(o, m)


def torus(name, cx, cy, cz, major_r, minor_r, m, axis="X", segs=18, minor_segs=8):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=segs,
        minor_segments=minor_segs,
        location=(cx, cy, cz),
    )
    o = bpy.context.active_object
    o.name = name
    if axis == "X":
        o.rotation_euler = Euler((0, math.radians(90), 0))
    elif axis == "Y":
        o.rotation_euler = Euler((math.radians(90), 0, 0))
    return _finish(o, m)


def rprof(w, h, radii, n=3):
    if isinstance(radii, (int, float)):
        radii = (radii,) * 4
    pts = []
    for k, (su, sv) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        r = max(0.0006, min(radii[k], w * 0.98, h * 0.98))
        cu, cv = su * (w - r), sv * (h - r)
        a0 = math.atan2(sv, su) - math.pi / 4
        for i in range(n + 1):
            a = a0 + (math.pi / 2) * i / n
            pts.append((cu + r * math.cos(a), cv + r * math.sin(a)))
    return pts


def ring(center, U, V, prof):
    c, U, V = Vector(center), Vector(U), Vector(V)
    return [c + U * u + V * v for (u, v) in prof]


def ring_xz(y, hw, zt, zb, rt=0.004, rb=0.009, n=3):
    return ring((0, y, (zt + zb) / 2), (1, 0, 0), (0, 0, 1), rprof(hw, max(0.002, (zt - zb) / 2), (rt, rt, rb, rb), n))


def ring_xy(cy, cz, w, d, r=0.006, n=3):
    return ring((0, cy, cz), (1, 0, 0), (0, 1, 0), rprof(w, d, r, n))


def loft(name, sections, m, caps=True):
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in sec] for sec in sections]
    for a, b in zip(rings, rings[1:]):
        n = len(a)
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return _finish(o, m)


def empty(name, x, y, z):
    e = bpy.data.objects.new(name, None)
    e.location = (x, y, z)
    e.empty_display_size = 0.02
    bpy.context.collection.objects.link(e)
    return e


def smooth_by_angle(o, angle=math.radians(40)):
    me = o.data
    for p in me.polygons:
        p.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        lf = e.link_faces
        e.smooth = len(lf) == 2 and e.calc_face_angle(0) < angle
    bm.to_mesh(me)
    bm.free()


def wood_uv(o, scale=3.0):
    me = o.data
    wood_idx = {i for i, m in enumerate(me.materials) if m and m.name in ("gun_wood", "gun_bakelite")}
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        if f.material_index in wood_idx:
            for l in f.loops:
                p = l.vert.co
                l[uv].uv = (p.y * scale, (p.z + 0.35 * p.x) * scale)
    bm.to_mesh(me)
    bm.free()


def box_uv(o, scale=8.0, skip=("gun_wood", "gun_bakelite", "scope_glass")):
    me = o.data
    skip_idx = {i for i, m in enumerate(me.materials) if m and m.name in skip}
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        if f.material_index in skip_idx:
            continue
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            p = l.vert.co
            u, v = ((p.y, p.z), (p.x, p.z), (p.x, p.y))[ax]
            l[uv].uv = (u * scale, v * scale)
    bm.to_mesh(me)
    bm.free()


def lens_uv(o):
    me = o.data
    idx = {i for i, m in enumerate(me.materials) if m and m.name == "scope_glass"}
    if not idx:
        return
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    faces = [f for f in bm.faces if f.material_index in idx]
    seen = set()
    for f0 in faces:
        if f0.index in seen:
            continue
        island, stack = [], [f0]
        while stack:
            f = stack.pop()
            if f.index in seen or f.material_index not in idx:
                continue
            seen.add(f.index)
            island.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    stack.append(g)
        xs = [v.co.x for f in island for v in f.verts]
        zs = [v.co.z for f in island for v in f.verts]
        x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
        for f in island:
            for l in f.loops:
                p = l.vert.co
                l[uv].uv = ((p.x - x0) / max(1e-6, x1 - x0), (p.z - z0) / max(1e-6, z1 - z0))
    bm.to_mesh(me)
    bm.free()


def mark_bevel(o, wear=True):
    me = o.data
    idx = next((i for i, m in enumerate(me.materials) if m and m.name == "_wearmark"), None)
    if wear:
        col = me.color_attributes.get("Col") or me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
        data = col.data
        for p in me.polygons:
            w = 1.0 if p.material_index == idx else 0.0
            for li in p.loop_indices:
                data[li].color = (w, 1.0 - w, 0.0, 1.0)
    if idx is not None:
        for p in me.polygons:
            if p.material_index == idx:
                p.material_index = 0
        me.materials.pop(index=idx)


def bake_wear(o):
    me = o.data
    ca = me.color_attributes.get("Col")
    if ca:
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = me.color_attributes.active_color_index


def join(objs, name, origin_zero=False, uv_scale=8.0, wear=True):
    objs = [o for o in objs if o and o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    for o in objs:
        bpy.context.view_layer.objects.active = o
        for md in list(o.modifiers):
            try:
                bpy.ops.object.modifier_apply(modifier=md.name)
            except Exception:
                o.modifiers.remove(md)
        mark_bevel(o, wear)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=origin_zero, rotation=True, scale=True)
    smooth_by_angle(o)
    wood_uv(o)
    box_uv(o, uv_scale)
    lens_uv(o)
    if wear:
        bake_wear(o)
    return o


def export(name: str) -> None:
    bpy.ops.object.select_all(action="SELECT")
    path = os.path.join(OUT, f"{name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_lights=False,
        export_cameras=False,
        export_animations=False,
        export_extras=True,
        export_image_format="NONE",
        export_colors=True,
    )
    print(f"Exported {name}.glb ({os.path.getsize(path) / 1024:.1f} KB)")


# ------------------------------------------------------------ anatomical hands & sleeves (MIT)
THUMB_OPEN = ((0.70, 0.62, -0.34), (0.22, 0.86, -0.46))
THUMB_SIDE = ((0.32, -0.12, -0.94), (0.85, 0.10, -0.52))
THUMB_LOCK = ((0.08, 0.30, -0.95), (-0.42, 0.78, -0.46))
PALM_STATIONS = (
    (-0.078, 0.0280, 0.0135, -0.0125, 0.010, 0.009),
    (-0.060, 0.0290, 0.0140, -0.0135, 0.010, 0.009),
    (-0.044, 0.0320, 0.0155, -0.0155, 0.012, 0.010),
    (-0.026, 0.0350, 0.0165, -0.0170, 0.013, 0.010),
    (-0.008, 0.0370, 0.0170, -0.0165, 0.013, 0.009),
    (0.012, 0.0380, 0.0170, -0.0145, 0.013, 0.008),
    (0.028, 0.0380, 0.0150, -0.0125, 0.012, 0.007),
    (0.040, 0.0375, 0.0120, -0.0105, 0.010, 0.006),
    (0.047, 0.0340, 0.0080, -0.0075, 0.007, 0.005),
    (0.051, 0.0260, 0.0035, -0.0030, 0.003, 0.003),
)
FINGERS = (
    (0.0270, 0.044, 0.0030, (0.041, 0.026, 0.020), 0.0079, 3.0, 0.97),
    (0.0090, 0.047, 0.0050, (0.045, 0.028, 0.021), 0.0081, 0.5, 1.00),
    (-0.0090, 0.043, 0.0030, (0.042, 0.026, 0.020), 0.0076, -2.0, 1.03),
    (-0.0270, 0.036, -0.0010, (0.033, 0.021, 0.017), 0.0067, -4.5, 1.06),
)
CURL_DEG = (62, 55, 40)
SLEEVE_START = 0.095
GRIP_F, GRIP_B = (-0.15, 0.89, -0.37), (0.99, 0.11, -0.08)
F_SUPPORT, SUPPORT_B = (0.97, 0.05, 0.24), (0.24, -0.10, -0.97)


def oval(w, h, n=14, flat=0.0):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        u, v = w * math.cos(a), h * math.sin(a)
        if v < 0:
            v *= 1.0 - flat
        pts.append((u, v))
    return pts


def tube(name, stations, m, n=14, V0=(0, 0, 1), caps=True):
    V0 = Vector(V0)
    secs = []
    for st in stations:
        p, t, w, h = Vector(st[0]), Vector(st[1]).normalized(), st[2], st[3]
        flat = st[4] if len(st) > 4 else 0.0
        V = Vector(st[5]) if len(st) > 5 else V0
        V = (V - t * V.dot(t)).normalized()
        U = V.cross(t)
        secs.append(ring(p, U, V, oval(w, h, n, flat)))
    return loft(name, secs, m, caps)


def finger(name, k, dirs, Ls, r, m, back, n=14):
    st = []
    d0 = dirs[0]
    st.append((k - d0 * 0.014, d0, r * 0.92, r * 0.92, 0.0, back[0]))
    st.append((k - d0 * 0.006, d0, r * 0.98, r * 0.98, 0.0, back[0]))
    p = Vector(k)
    for j, (d, L) in enumerate(zip(dirs, Ls)):
        rj = r * (1.0, 0.92, 0.84)[j]
        bis = d if j == 0 else (dirs[j - 1] + d).normalized()
        bk = back[j] if j == 0 else (back[j - 1] + back[j]).normalized()
        bulge = (1.14, 1.10, 1.06)[j]
        lift = (0.0018, 0.0012, 0.0007)[j]
        st.append((p + bk * lift, bis, rj * bulge, rj * bulge * 0.95, 0.0, bk))
        if j < 2:
            st.append((p + d * L * 0.30, d, rj * 0.97, rj * 0.97, 0.15, back[j]))
            st.append((p + d * L * 0.66, d, rj * 0.95, rj * 0.95, 0.15, back[j]))
        else:
            st.append((p + d * L * 0.30, d, rj * 0.96, rj * 0.96, 0.15, back[j]))
            st.append((p + d * L * 0.60, d, rj * 0.92, rj * 0.90, 0.22, back[j]))
            st.append((p + d * (L - rj * 0.45), d, rj * 0.80, rj * 0.72, 0.25, back[j]))
            st.append((p + d * (L + rj * 0.05), d, rj * 0.45, rj * 0.38, 0.20, back[j]))
        p = p + d * L
    return tube(name, st, m, n=n), p


def hand(name, pos, F, B, right=True, curl=1.0, thumb=THUMB_OPEN, scale=1.0, index=None):
    s = -1 if right else 1
    G = M_GLOVE
    parts = []
    secs = []
    for (y, hw, zt, zb, rt, rb) in PALM_STATIONS:
        pts = ring((0, y, (zt + zb) / 2), (1, 0, 0), (0, 0, 1), rprof(hw, (zt - zb) / 2, (rt, rt, rb, rb), 3))
        t = max(0.0, min(1.0, (y + 0.010) / 0.050))
        dome = 0.0035 * max(0.0, min(1.0, (y + 0.050) / 0.040)) * (1.0 - max(0.0, (y - 0.036) / 0.015))
        for p in pts:
            u = s * p.x / 0.038
            p.z -= 0.0035 * curl * t * u * u
            p.z += 0.0020 * t * u
            if p.z > 0.004:
                p.z += dome * (1.0 - u * u) * min(1.0, p.z / 0.012)
            p.y += t * (0.004 * u - 0.007 * u * u)
        secs.append(pts)
    parts.append(loft(name + "_palm", secs, G))
    parts.append(sphere(name + "_thenar", s * 0.023, -0.012, -0.011, 0.020, G, sx=1.0, sy=1.40, sz=0.55, segs=14, rings=8))
    parts.append(sphere(name + "_heel", -s * 0.019, -0.031, -0.010, 0.017, G, sx=0.95, sy=1.55, sz=0.50, segs=14, rings=8))

    A = Vector((1, 0, 0))
    for i, (fx, ky, kz, Ls, r, sp, cm) in enumerate(FINGERS):
        angs = [math.radians(a) for a in index[:3]] if (i == 0 and index) else [math.radians(a * curl * cm) for a in CURL_DEG]
        sp = math.radians(index[3] if (i == 0 and index) else sp)
        dirs, backs, ang = [], [], 0.0
        for a in angs:
            ang += a
            d = Vector((s * math.sin(sp) * math.cos(ang), math.cos(sp) * math.cos(ang), -math.sin(ang))).normalized()
            dirs.append(d)
            backs.append(A.cross(d).normalized())
        o, _ = finger(name + "_f%d" % i, Vector((s * fx, ky, kz)), dirs, Ls, r, G, backs)
        parts.append(o)

    cmc = Vector((s * 0.022, -0.038, -0.007))
    mcp = Vector((s * 0.037, -0.006, -0.009))
    dm = (mcp - cmc).normalized()
    d1 = Vector((s * thumb[0][0], thumb[0][1], thumb[0][2])).normalized()
    d2 = Vector((s * thumb[1][0], thumb[1][1], thumb[1][2])).normalized()
    L1, L2, r = 0.038, 0.030, 0.0105
    ip = mcp + d1 * L1
    tip = ip + d2 * L2
    nail = (s * 0.5, 0.0, 0.87)
    parts.append(
        tube(
            name + "_thumb",
            [
                (cmc - dm * 0.008, dm, 0.0110, 0.0100),
                (cmc + dm * 0.012, dm, 0.0135, 0.0115),
                (mcp, (dm + d1).normalized(), r * 1.12, r * 1.05),
                (mcp + d1 * 0.30 * L1, d1, r * 0.98, r * 0.95, 0.10),
                (mcp + d1 * 0.70 * L1, d1, r * 0.95, r * 0.92, 0.10),
                (ip, (d1 + d2).normalized(), r * 1.02, r * 0.98),
                (ip + d2 * 0.30 * L2, d2, r * 0.88, r * 0.86, 0.15),
                (ip + d2 * 0.62 * L2, d2, r * 0.82, r * 0.78, 0.22),
                (tip - d2 * r * 0.40, d2, r * 0.70, r * 0.62, 0.25),
                (tip + d2 * r * 0.05, d2, r * 0.40, r * 0.34, 0.20),
            ],
            G,
            n=14,
            V0=nail,
        )
    )

    for i, (fx, ky, kz, Ls, r, sp, cm) in enumerate(FINGERS):
        a0 = (index[0] if (i == 0 and index) else CURL_DEG[0] * curl * cm) * 0.45
        parts.append(box(name + "_kn%d" % i, s * fx, ky - 0.006, kz + 0.0105, 0.0148, 0.016, 0.0065, G, bevel=0.0028, seg=3, rot=(-a0, 0, -s * sp)))
    parts.append(box(name + "_kpad", 0, 0.021, 0.0185, 0.054, 0.014, 0.005, G, bevel=0.0024, seg=3, rot=(-6, 0, 0)))
    parts.append(
        loft(
            name + "_cuff",
            [
                ring((0, y, 0.0005), (1, 0, 0), (0, 0, 1), rprof(hw, hh, 0.011, 3))
                for (y, hw, hh) in ((-0.062, 0.0285, 0.0140), (-0.065, 0.0310, 0.0165), (-0.091, 0.0310, 0.0165), (-0.094, 0.0285, 0.0140))
            ],
            G,
        )
    )
    parts.append(
        loft(
            name + "_strap",
            [
                ring((0, y, 0.0005), (1, 0, 0), (0, 0, 1), rprof(hw, hh, 0.012, 3))
                for (y, hw, hh) in ((-0.072, 0.0312, 0.0167), (-0.0735, 0.0325, 0.0180), (-0.0855, 0.0325, 0.0180), (-0.087, 0.0312, 0.0167))
            ],
            M_RUBBER,
        )
    )
    parts.append(box(name + "_strap_tab", s * 0.018, -0.0795, 0.0190, 0.020, 0.013, 0.0040, M_RUBBER, bevel=0.0015, rot=(0, s * 6, 0)))
    o = join(parts, name, uv_scale=26.0, wear=False)

    me = o.data
    me.materials.append(M_GLOVE_P)
    pi = len(me.materials) - 1
    gi = [i for i, m in enumerate(me.materials) if m and m.name == "glove"][0]
    for f in me.polygons:
        if f.material_index == gi and f.normal.z < -0.25:
            f.material_index = pi
    F = Vector(F).normalized()
    B = Vector(B)
    B = (B - F * B.dot(F)).normalized()
    X = F.cross(B)
    M = Matrix((X, F, B)).transposed().to_4x4()
    W = Matrix.Translation(Vector(pos)) @ M @ Matrix.Scale(scale, 4)
    o.matrix_world = W
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def _sleeve_path(p0, via, p1):
    d1, d2 = via - p0, p1 - via
    L1, L2 = max(0.01, d1.length), max(0.01, d2.length)
    n1, n2 = d1 / L1, d2 / L2
    k = min(0.035, L1 * 0.75, L2 * 0.35)
    a, b = via - n1 * k, via + n2 * k
    Lb = max(0.01, (2 * k + (a - b).length) / 2)
    total = (L1 - k) + Lb + (L2 - k)

    def at(u):
        if u <= L1 - k:
            return p0 + n1 * u, n1
        if u >= L1 - k + Lb:
            return b + n2 * (u - (L1 - k + Lb)), n2
        t = (u - (L1 - k)) / Lb
        return (1 - t) ** 2 * a + 2 * (1 - t) * t * via + t * t * b, ((1 - t) * (via - a) + t * (b - via)).normalized()

    return at, total, L1


def arm_bent(name, p0, via, p1, r0=0.028, r1=0.038, major=None):
    p0, via, p1 = Vector(p0), Vector(via), Vector(p1)
    at, total, L1 = _sleeve_path(p0, via, p1)
    n1 = (via - p0).normalized()
    n2 = (p1 - via).normalized()
    if major is None:
        N = n1.cross(n2)
        major = N.normalized() if N.length > 0.15 else n1.orthogonal()
    major = Vector(major).normalized()
    st = [(-0.003, 1.03), (0.002, 1.15), (0.009, 1.15), (0.014, 1.04), (0.018, 1.00)]
    for i in range(4):
        st += [(0.024 + i * 0.012, 1.065), (0.030 + i * 0.012, 0.99)]
    u = 0.066
    while u + 0.03 < total - 0.05:
        u += 0.03
        st.append((u, 1.0))
    st += [(total - 0.046, 1.0), (total - 0.038, 1.045), (total - 0.030, 0.995), (total - 0.022, 1.04), (total - 0.014, 1.0), (total, 1.0)]
    st += [(L1 + du, 1.0) for du in (-0.02, -0.01, 0.0, 0.01, 0.02)]
    st.sort()
    stations = []
    last = -1.0
    for (u, m) in st:
        if u > total or u - last < 0.0025:
            continue
        last = u
        pos, tan = at(u)
        f = min(1.0, max(0.0, (u - 0.02) / max(0.05, total - 0.02)))
        f = f * f * (3 - 2 * f)
        r = (r0 + (r1 - r0) * f) * m
        ratio = 1.22 - 0.14 * f
        stations.append((pos, tan, r / ratio, r * ratio, 0.0, major))
    o = tube(name, stations, M_SLEEVE, n=20)
    return join([o], name, uv_scale=14.0, wear=False)


def GRIP_R(pos):
    F = Vector(GRIP_F).normalized()
    B = Vector(GRIP_B)
    B = (B - F * B.dot(F)).normalized()
    X = F.cross(B)
    return tuple(Vector(pos) - X * 0.010)


def grip_hand_r(pos):
    return hand("HandR", pos, F=GRIP_F, B=GRIP_B, right=True, index=(0, 75, 85, 20))


def support_hand_l(pos):
    return hand("HandL", pos, F=F_SUPPORT, B=SUPPORT_B, right=False, curl=1.1, thumb=THUMB_SIDE)


def arm_from(name, hand_pos, F, elbow, r0=0.029, r1=0.040, B=None):
    F = Vector(F).normalized()
    p0 = Vector(hand_pos) - F * SLEEVE_START
    major = None
    if B is not None:
        B = Vector(B)
        B = (B - F * B.dot(F)).normalized()
        major = F.cross(B)
    return arm_bent(name, p0, p0 - F * 0.022, elbow, r0, r1, major)


def add_rifle_hands(hr_pos=(0.028, -0.078, -0.080), hl_pos=(-0.016, 0.265, -0.062)):
    HR = GRIP_R(hr_pos)
    grip_hand_r(HR)
    arm_from("ArmR", HR, GRIP_F, (0.12, -0.34, -0.30), B=GRIP_B)
    support_hand_l(hl_pos)
    arm_from("ArmL", hl_pos, F_SUPPORT, (-0.20, 0.16, -0.30), B=SUPPORT_B)


def add_pistol_hands(hr_pos=(0.028, -0.074, -0.078), two_hand=True):
    HR = GRIP_R(hr_pos)
    grip_hand_r(HR)
    arm_from("ArmR", HR, GRIP_F, (0.14, -0.32, -0.28), B=GRIP_B)
    if two_hand:
        hl_pos = (-0.026, -0.028, -0.084)
        hand("HandL", hl_pos, F=(0.82, 0.45, -0.32), B=(-0.45, 0.12, -0.88), right=False, curl=0.95, thumb=THUMB_SIDE, scale=0.95)
        arm_from("ArmL", hl_pos, (0.82, 0.45, -0.32), (-0.18, -0.18, -0.32), B=(-0.45, 0.12, -0.88))


def add_picatinny_rail(parts, cx, y0, y1, cz, w=0.021, slots=12, axis="Z"):
    L = y1 - y0
    cy = 0.5 * (y0 + y1)
    parts.append(box("rail_base", cx, cy, cz, w, L, 0.007, M_BLACK, bevel=0.0015))
    for i in range(slots):
        yy = y0 + (i + 0.5) * (L / slots)
        parts.append(box(f"rail_lug_{i}", cx, yy, cz + (0.005 if axis == "Z" else 0), w + 0.002, L / (slots * 2.1), 0.003, M_STEEL, bevel=0.0008))


# ============================================================
# RIFLES (M4A4, M4A1-S, Galil AR, FAMAS, AUG, SG 553)
# ============================================================

def build_m4(silenced: bool):
    reset()
    P = []
    # AR-15 upper & lower receivers
    P.append(box("lower_recv", 0, 0.035, -0.014, 0.036, 0.215, 0.044, M_STEEL, bevel=0.003, seg=2))
    P.append(box("upper_recv", 0, 0.040, 0.018, 0.035, 0.210, 0.034, M_STEEL_L if not silenced else M_STEEL, bevel=0.004, seg=2))
    # brass deflector + forward assist
    P.append(box("deflector", 0.022, -0.004, 0.015, 0.012, 0.018, 0.018, M_BLACK, bevel=0.002))
    P.append(cyl("fwd_assist", 0.022, -0.032, 0.015, 0.007, 0.024, M_BLACK, axis="Y", rot=(0, -18, 0), bevel=0.001))
    P.append(box("dust_cover", 0.018, 0.062, 0.016, 0.003, 0.056, 0.016, M_BLACK))
    add_picatinny_rail(P, 0, -0.060, 0.140, 0.038, slots=10)

    # M4A4 carry handle rear sight vs M4A1-S detachable carry handle
    P.append(box("ch_post_f", 0, 0.068, 0.052, 0.018, 0.018, 0.026, M_BLACK, bevel=0.002))
    P.append(box("ch_post_r", 0, -0.048, 0.054, 0.022, 0.028, 0.028, M_BLACK, bevel=0.002))
    P.append(box("ch_bar", 0, 0.010, 0.065, 0.018, 0.132, 0.010, M_BLACK, bevel=0.002))
    P.append(box("trit_rear", 0, -0.054, 0.064, 0.006, 0.006, 0.004, M_TRITIUM))

    # Magazine well & trigger group
    P.append(box("magwell", 0, 0.095, -0.046, 0.034, 0.068, 0.036, M_STEEL, bevel=0.003))
    P.append(box("tguard", 0, 0.005, -0.056, 0.010, 0.072, 0.005, M_BLACK, bevel=0.001))
    P.append(box("trigger", 0, 0.005, -0.042, 0.005, 0.006, 0.020, M_BLACK, rot=(14, 0, 0)))

    # A2 Pistol grip
    P.append(loft("grip", [ring_xy(cy, cz, w, d, r=0.006) for (cy, cz, w, d) in (
        (-0.042, -0.030, 0.014, 0.020), (-0.056, -0.068, 0.015, 0.022), (-0.074, -0.106, 0.016, 0.024), (-0.088, -0.134, 0.017, 0.025))], M_RUBBER))

    # Telescoping buffer tube + Crane / SOPMOD stock
    P.append(cyl("buffer_tube", 0, -0.165, 0.006, 0.0155, 0.200, M_BLACK, verts=16))
    P.append(loft("stock", [ring_xz(y, hw, zt, zb, rt=0.008, rb=0.008) for (y, hw, zt, zb) in (
        (-0.155, 0.022, 0.024, -0.022), (-0.230, 0.026, 0.024, -0.042), (-0.310, 0.026, 0.022, -0.088), (-0.340, 0.025, 0.022, -0.098))], M_BLACK if silenced else M_STEEL_L))
    P.append(box("buttpad", 0, -0.346, -0.038, 0.052, 0.014, 0.122, M_RUBBER, bevel=0.004))

    # Handguard: M4A4 Quad Rail vs M4A1-S Slim Ribbed Round Handguard
    P.append(cyl("delta_ring", 0, 0.150, 0.014, 0.026, 0.022, M_STEEL, verts=18))
    if silenced:
        P.append(cyl("hg_round", 0, 0.260, 0.014, 0.024, 0.210, M_BLACK, verts=20, bevel=0.002))
        for i in range(10):
            P.append(cyl(f"hg_rib_{i}", 0, 0.170 + i * 0.019, 0.014, 0.025, 0.006, M_RUBBER, verts=18))
    else:
        P.append(box("hg_body", 0, 0.260, 0.014, 0.044, 0.205, 0.044, M_BLACK, bevel=0.005))
        add_picatinny_rail(P, 0, 0.160, 0.355, 0.040, slots=10)
        P.append(box("rail_panel_l", -0.026, 0.255, 0.014, 0.008, 0.150, 0.022, M_TAN, bevel=0.002))
        P.append(box("rail_panel_r", 0.026, 0.255, 0.014, 0.008, 0.150, 0.022, M_TAN, bevel=0.002))

    # Front sight A-frame + Barrel + Birdcage
    P.append(box("fs_base", 0, 0.382, 0.022, 0.014, 0.042, 0.024, M_BLACK, bevel=0.002))
    P.append(box("fs_post_a", 0, 0.388, 0.050, 0.010, 0.022, 0.038, M_BLACK, bevel=0.002))
    P.append(box("fs_ear_l", -0.008, 0.390, 0.064, 0.003, 0.014, 0.016, M_BLACK))
    P.append(box("fs_ear_r", 0.008, 0.390, 0.064, 0.003, 0.014, 0.016, M_BLACK))
    P.append(box("trit_front", 0, 0.390, 0.065, 0.003, 0.003, 0.008, M_TRITIUM))

    P.append(cyl("barrel", 0, 0.450, 0.014, 0.0092, 0.380, M_BLACK, verts=16))
    P.append(cyl("flash_hider", 0, 0.560, 0.014, 0.0112, 0.045, M_STEEL, verts=16))
    join(P, "M4_Body")

    # Separate Bolt / Charging Handle
    join([box("bolt_t", 0, -0.062, 0.028, 0.036, 0.014, 0.010, M_STEEL, bevel=0.002),
          cyl("bolt_rod", 0, -0.015, 0.028, 0.004, 0.095, M_BLACK, verts=10)], "Bolt", origin_zero=False)

    # Separate Mag (20rd straight for M4A1-S vs 30rd curved STANAG for M4A4)
    if silenced:
        join([box("mag_b", 0, 0.096, -0.102, 0.023, 0.058, 0.108, M_STEEL_L, bevel=0.002, rot=(6, 0, 0)),
              box("mag_fp", 0, 0.102, -0.156, 0.026, 0.062, 0.008, M_BLACK, bevel=0.001, rot=(6, 0, 0))], "Mag")
    else:
        secs = []
        p = Vector((0, 0.095, -0.040))
        for i in range(7):
            th = math.radians(4 + 28 * i / 6)
            nv = Vector((0, math.cos(th), math.sin(th)))
            secs.append(ring(p, (1, 0, 0), nv, rprof(0.012, 0.029, 0.003, 2)))
            p = p + Vector((0, math.sin(th), -math.cos(th))) * 0.027
        join([loft("stanag", secs, M_STEEL_L)], "Mag")

    if silenced:
        join([cyl("sup_body", 0, 0.655, 0.014, 0.0195, 0.195, M_BLACK, verts=22, bevel=0.002),
              cyl("sup_collar", 0, 0.562, 0.014, 0.0210, 0.020, M_STEEL, verts=22),
              cyl("sup_bore", 0, 0.752, 0.014, 0.008, 0.004, M_RUBBER, verts=12)], "Silencer")

    add_rifle_hands(hr_pos=(0.028, -0.078, -0.080), hl_pos=(-0.016, 0.255, -0.048))
    empty("Muzzle", 0, 0.758 if silenced else 0.585, 0.014)
    empty("Eject", 0.026, 0.062, 0.018)
    export("cs2_m4a1s" if silenced else "cs2_m4a4")


def build_galil():
    reset()
    P = []
    P.append(box("recv", 0, 0.040, 0.0, 0.038, 0.255, 0.056, M_STEEL, bevel=0.003, seg=2))
    P.append(box("dustcover", 0, 0.045, 0.032, 0.034, 0.230, 0.022, M_STEEL_L, bevel=0.008, seg=3))
    add_picatinny_rail(P, 0, -0.050, 0.150, 0.045, slots=10)
    P.append(box("grip", 0, -0.056, -0.078, 0.030, 0.044, 0.102, M_BLACK, bevel=0.006, rot=(-18, 0, 0)))
    # Folding tubular skeleton stock
    P.append(cyl("stock_top", 0, -0.220, 0.014, 0.007, 0.255, M_STEEL_L, verts=12))
    P.append(seg_cyl("stock_bot", (0, -0.095, -0.020), (0, -0.340, -0.072), 0.007, M_STEEL_L, verts=12))
    P.append(box("buttplate", 0, -0.346, -0.029, 0.030, 0.014, 0.105, M_RUBBER, bevel=0.004))
    # Ventilated forend
    P.append(box("hg", 0, 0.265, -0.004, 0.046, 0.200, 0.052, M_BLACK, bevel=0.006))
    for i in range(5):
        for sx in (-1, 1):
            P.append(box(f"vent_{i}_{sx}", sx * 0.024, 0.195 + i * 0.030, 0.0, 0.003, 0.016, 0.012, M_RUBBER))
    P.append(cyl("barrel", 0, 0.480, 0.008, 0.009, 0.280, M_BLACK, verts=16))
    P.append(cyl("brake", 0, 0.625, 0.008, 0.012, 0.042, M_STEEL, verts=16))
    P.append(box("fs", 0, 0.560, 0.032, 0.014, 0.024, 0.032, M_BLACK, bevel=0.002))
    join(P, "Galil")
    join([box("charging", 0.026, 0.020, 0.022, 0.016, 0.022, 0.014, M_STEEL, bevel=0.002)], "Bolt")
    secs = []
    p = Vector((0, 0.088, -0.028))
    for i in range(8):
        th = math.radians(10 + 44 * i / 7)
        nv = Vector((0, math.cos(th), math.sin(th)))
        secs.append(ring(p, (1, 0, 0), nv, rprof(0.014, 0.031, 0.003, 2)))
        p = p + Vector((0, math.sin(th), -math.cos(th))) * 0.028
    join([loft("mag", secs, M_BLACK)], "Mag")
    add_rifle_hands(hr_pos=(0.028, -0.072, -0.080), hl_pos=(-0.016, 0.255, -0.056))
    empty("Muzzle", 0, 0.650, 0.008)
    empty("Eject", 0.028, 0.08, 0.02)
    export("cs2_galil")


def build_famas():
    reset()
    P = []
    # French bullpup silhouette: receiver stretches back to shoulder pad, iconic long carry handle
    P.append(box("bullpup_hull", 0, -0.050, -0.004, 0.046, 0.430, 0.068, M_BLACK, bevel=0.007, seg=3))
    P.append(box("buttpad", 0, -0.270, -0.010, 0.048, 0.018, 0.098, M_RUBBER, bevel=0.004))
    P.append(box("cheek", 0, -0.155, 0.038, 0.040, 0.175, 0.016, M_STEEL, bevel=0.004))
    # Carry handle arch
    P.append(box("arch_r", 0, -0.065, 0.058, 0.026, 0.032, 0.058, M_BLACK, bevel=0.004))
    P.append(box("arch_f", 0, 0.235, 0.056, 0.026, 0.032, 0.054, M_BLACK, bevel=0.004))
    P.append(box("arch_top", 0, 0.085, 0.082, 0.028, 0.330, 0.016, M_BLACK, bevel=0.003))
    P.append(box("trit_f", 0, 0.242, 0.092, 0.004, 0.004, 0.008, M_TRITIUM))
    # Handguard & grip & big full guard
    P.append(box("forend", 0, 0.195, -0.008, 0.044, 0.145, 0.050, M_BLACK, bevel=0.005))
    P.append(box("grip", 0, 0.030, -0.072, 0.032, 0.046, 0.100, M_RUBBER, bevel=0.006, rot=(-16, 0, 0)))
    P.append(box("tguard_full", 0, 0.055, -0.082, 0.014, 0.016, 0.105, M_BLACK, bevel=0.002, rot=(-10, 0, 0)))
    # Folded bipod legs + barrel
    for sx in (-1, 1):
        P.append(cyl(f"bipod_{sx}", sx * 0.026, 0.140, 0.026, 0.005, 0.220, M_STEEL, verts=10))
    P.append(cyl("barrel", 0, 0.365, 0.014, 0.010, 0.240, M_STEEL, verts=16))
    P.append(cyl("fh", 0, 0.485, 0.014, 0.012, 0.038, M_BLACK, verts=16))
    join(P, "FAMAS")
    join([cyl("bolt_handle", 0, 0.085, 0.062, 0.007, 0.045, M_STEEL, verts=12)], "Bolt")
    # Bullpup magazine BEHIND the grip (y ~ -0.125)
    join([box("mag_b", 0, -0.125, -0.090, 0.026, 0.058, 0.135, M_STEEL_L, bevel=0.002)], "Mag")
    add_rifle_hands(hr_pos=(0.028, 0.015, -0.076), hl_pos=(-0.016, 0.205, -0.054))
    empty("Muzzle", 0, 0.506, 0.014)
    empty("Eject", 0.028, -0.140, 0.018)
    export("cs2_famas")


def build_aug():
    reset()
    P = []
    # Steyr AUG olive-green futuristic polymer bullpup
    P.append(loft("aug_hull", [ring_xz(y, hw, zt, zb, rt=0.010, rb=0.012) for (y, hw, zt, zb) in (
        (-0.260, 0.024, 0.032, -0.080), (-0.120, 0.025, 0.036, -0.065), (0.040, 0.024, 0.036, -0.040), (0.195, 0.022, 0.034, -0.028), (0.265, 0.018, 0.026, -0.022))], M_GREEN))
    P.append(box("buttpad", 0, -0.266, -0.024, 0.048, 0.016, 0.116, M_RUBBER, bevel=0.005))
    P.append(box("grip", 0, 0.015, -0.074, 0.032, 0.044, 0.098, M_GREEN, bevel=0.007, rot=(-16, 0, 0)))
    P.append(box("winter_guard", 0, 0.045, -0.078, 0.014, 0.012, 0.098, M_GREEN, bevel=0.003, rot=(-8, 0, 0)))
    P.append(box("foregrip", 0, 0.235, -0.072, 0.024, 0.030, 0.092, M_BLACK, bevel=0.005, rot=(12, 0, 0)))
    # Integrated Swarovski tubular scope + lenses
    P.append(box("scope_bridge", 0, 0.065, 0.050, 0.026, 0.145, 0.032, M_STEEL, bevel=0.004))
    P.append(cyl("scope_tube", 0, 0.065, 0.082, 0.017, 0.185, M_GREEN, verts=20))
    P.append(cyl("scope_eye", 0, -0.032, 0.082, 0.020, 0.034, M_BLACK, verts=20))
    P.append(cyl("ScopeOcularMesh", 0, -0.050, 0.082, 0.016, 0.003, M_GLASS, verts=20))
    P.append(cyl("ScopeLensMesh", 0, 0.160, 0.082, 0.015, 0.003, M_GLASS, verts=20))
    P.append(cyl("barrel", 0, 0.415, 0.018, 0.010, 0.340, M_BLACK, verts=16))
    P.append(cyl("tulip_fh", 0, 0.590, 0.018, 0.012, 0.046, M_STEEL, verts=16))
    join(P, "AUG")
    join([cyl("charging", -0.024, 0.155, 0.032, 0.007, 0.028, M_BLACK, axis="X", verts=12)], "Bolt")
    join([box("mag_b", 0, -0.115, -0.092, 0.026, 0.060, 0.125, M_BLACK, bevel=0.003, rot=(8, 0, 0))], "Mag")
    add_rifle_hands(hr_pos=(0.028, 0.0, -0.076), hl_pos=(-0.018, 0.220, -0.072))
    empty("Muzzle", 0, 0.615, 0.018)
    empty("Eject", 0.026, -0.115, 0.015)
    export("cs2_aug")


def build_sg553():
    reset()
    P = []
    P.append(box("lower", 0, 0.035, -0.014, 0.038, 0.220, 0.044, M_BLACK, bevel=0.003))
    P.append(box("upper", 0, 0.040, 0.018, 0.036, 0.215, 0.034, M_STEEL, bevel=0.004))
    P.append(box("hg", 0, 0.250, 0.006, 0.044, 0.195, 0.052, M_BLACK, bevel=0.006))
    add_picatinny_rail(P, 0, -0.060, 0.280, 0.039, slots=14)
    # Mounted ACOG optic
    P.append(box("acog_mount", 0, 0.035, 0.050, 0.022, 0.085, 0.016, M_BLACK, bevel=0.002))
    P.append(cyl("acog_tube", 0, 0.035, 0.074, 0.018, 0.135, M_STEEL, verts=20))
    P.append(cyl("acog_bell", 0, 0.105, 0.074, 0.024, 0.040, M_BLACK, verts=20, r2=0.025))
    P.append(cyl("ScopeOcularMesh", 0, -0.035, 0.074, 0.016, 0.003, M_GLASS, verts=20))
    P.append(cyl("ScopeLensMesh", 0, 0.126, 0.074, 0.022, 0.003, M_GLASS, verts=20))
    P.append(box("grip", 0, -0.046, -0.078, 0.031, 0.046, 0.105, M_RUBBER, bevel=0.006, rot=(-18, 0, 0)))
    P.append(box("stock_beam", 0, -0.215, -0.004, 0.026, 0.265, 0.036, M_BLACK, bevel=0.005))
    P.append(box("buttpad", 0, -0.348, -0.024, 0.036, 0.016, 0.105, M_RUBBER, bevel=0.004))
    P.append(cyl("barrel", 0, 0.440, 0.012, 0.0095, 0.220, M_BLACK, verts=16))
    P.append(cyl("fh", 0, 0.555, 0.012, 0.012, 0.040, M_STEEL, verts=16))
    join(P, "SG553")
    join([cyl("bolt_handle", 0.028, 0.055, 0.016, 0.005, 0.024, M_STEEL, axis="X", verts=10)], "Bolt")
    join([box("mag_b", 0, 0.095, -0.108, 0.027, 0.062, 0.155, M_STEEL_L, bevel=0.003, rot=(12, 0, 0))], "Mag")
    add_rifle_hands(hr_pos=(0.028, -0.072, -0.080), hl_pos=(-0.016, 0.245, -0.052))
    empty("Muzzle", 0, 0.578, 0.012)
    empty("Eject", 0.026, 0.055, 0.018)
    export("cs2_sg553")


# ============================================================
# SNIPER (SSG 08 Scout)
# ============================================================

def build_ssg08():
    reset()
    P = []
    ZB, ZS = 0.026, 0.078
    # Light-grey/charcoal tactical polymer Scout chassis
    P.append(loft("forend", [ring_xz(y, hw, zt, zb, rt=0.006, rb=0.011) for (y, hw, zt, zb) in (
        (0.08, 0.022, 0.016, -0.042), (0.28, 0.020, 0.014, -0.036), (0.46, 0.017, 0.008, -0.026))], M_STEEL_L))
    P.append(box("chassis", 0, -0.015, -0.012, 0.044, 0.220, 0.060, M_STEEL_L, bevel=0.009, seg=3))
    P.append(loft("grip", [ring_xy(cy, cz, w, d, r=0.007) for (cy, cz, w, d) in (
        (-0.038, -0.042, 0.015, 0.021), (-0.058, -0.088, 0.016, 0.024), (-0.076, -0.132, 0.017, 0.027))], M_BLACK))
    P.append(box("stock_beam", 0, -0.235, -0.015, 0.036, 0.295, 0.068, M_STEEL_L, bevel=0.009))
    P.append(box("cheek", 0, -0.235, 0.034, 0.034, 0.145, 0.024, M_BLACK, bevel=0.007))
    P.append(box("buttpad", 0, -0.390, -0.035, 0.040, 0.022, 0.130, M_RUBBER, bevel=0.005))
    P.append(cyl("recv", 0, 0.020, ZB, 0.016, 0.260, M_BLACK, verts=18))
    add_picatinny_rail(P, 0, -0.040, 0.120, ZB + 0.018, slots=8)
    P.append(cyl("barrel", 0, 0.560, ZB, 0.012, 0.800, M_BLACK, verts=18, r2=0.0095))
    P.append(cyl("muzzle_cap", 0, 0.968, ZB, 0.0115, 0.028, M_STEEL, verts=16))
    # Scope
    P.append(cyl("scope_tube", 0, 0.045, ZS, 0.014, 0.180, M_BLACK, verts=22))
    P.append(cyl("scope_obj", 0, 0.185, ZS, 0.0145, 0.085, M_BLACK, verts=22, r2=0.024))
    P.append(cyl("scope_eye", 0, -0.105, ZS, 0.019, 0.055, M_BLACK, verts=22))
    P.append(cyl("ScopeOcularMesh", 0, -0.134, ZS, 0.016, 0.003, M_GLASS, verts=20))
    P.append(cyl("ScopeLensMesh", 0, 0.230, ZS, 0.022, 0.003, M_GLASS, verts=20))
    for y in (0.0, 0.10):
        P.append(cyl(f"ring_{y}", 0, y, ZS, 0.018, 0.014, M_STEEL, verts=20))
        P.append(box(f"ringb_{y}", 0, y, 0.5 * (ZS + ZB + 0.020), 0.020, 0.014, ZS - ZB - 0.016, M_BLACK))
    join(P, "SSG08")

    a = Vector((0.015, -0.072, ZB))
    b = Vector((0.050, -0.095, ZB - 0.026))
    join([cyl("bolt_s", 0, -0.135, ZB, 0.010, 0.060, M_STEEL, verts=14),
          seg_cyl("bolt_h", a, b, 0.005, M_STEEL, verts=10),
          sphere("bolt_b", b.x, b.y, b.z, 0.011, M_BLACK)], "Bolt", origin_zero=True)
    join([box("mag_b", 0, 0.085, -0.055, 0.028, 0.075, 0.044, M_BLACK, bevel=0.002)], "Mag")
    add_rifle_hands(hr_pos=(0.030, -0.078, -0.090), hl_pos=(-0.016, 0.300, -0.055))
    empty("Muzzle", 0, 0.985, ZB)
    empty("Eject", 0.028, 0.040, 0.045)
    export("cs2_ssg08")


# ============================================================
# SMGs (P90, MP9, MAC-10)
# ============================================================

def build_p90():
    reset()
    P = []
    # Smooth contoured FN P90 bullpup chassis with signature forward grip aperture
    P.append(loft("p90_body", [ring_xz(y, hw, zt, zb, rt=0.012, rb=0.014) for (y, hw, zt, zb) in (
        (-0.200, 0.024, 0.026, -0.088), (-0.060, 0.025, 0.032, -0.072), (0.080, 0.024, 0.034, -0.048), (0.210, 0.022, 0.032, -0.046))], M_BLACK))
    P.append(box("buttpad", 0, -0.208, -0.030, 0.050, 0.018, 0.118, M_RUBBER, bevel=0.005))
    P.append(box("grip_rear", 0, -0.015, -0.074, 0.030, 0.042, 0.092, M_BLACK, bevel=0.006, rot=(-16, 0, 0)))
    P.append(box("grip_fwd", 0, 0.145, -0.072, 0.028, 0.038, 0.088, M_BLACK, bevel=0.006, rot=(18, 0, 0)))
    P.append(box("lower_bridge", 0, 0.065, -0.115, 0.026, 0.165, 0.018, M_BLACK, bevel=0.005))
    # Upper optic bridge + reflex sight
    P.append(box("sight_base", 0, 0.175, 0.054, 0.030, 0.080, 0.042, M_STEEL, bevel=0.004))
    P.append(cyl("reflex_ring", 0, 0.175, 0.086, 0.016, 0.042, M_BLACK, verts=18))
    P.append(cyl("ScopeLensMesh", 0, 0.175, 0.086, 0.013, 0.004, M_GLASS, verts=18))
    P.append(box("sight_dot", 0, 0.175, 0.086, 0.003, 0.003, 0.003, M_TRITIUM))
    P.append(cyl("muzzle", 0, 0.255, 0.012, 0.011, 0.055, M_STEEL, verts=16))
    join(P, "P90")
    join([box("charging_l", -0.026, 0.125, 0.012, 0.010, 0.022, 0.012, M_STEEL, bevel=0.002)], "Bolt")
    # Horizontal top 50-round translucent/brass magazine!
    join([box("mag_housing", 0, 0.010, 0.044, 0.042, 0.245, 0.022, M_STEEL_L, bevel=0.004),
          box("brass_row", 0, -0.010, 0.044, 0.036, 0.195, 0.014, M_BRASS)], "Mag")
    add_rifle_hands(hr_pos=(0.026, -0.032, -0.078), hl_pos=(-0.020, 0.145, -0.074))
    empty("Muzzle", 0, 0.285, 0.012)
    empty("Eject", 0.0, -0.09, -0.08)
    export("cs2_p90")


def build_mp9():
    reset()
    P = []
    P.append(box("upper", 0, 0.060, 0.014, 0.042, 0.230, 0.046, M_BLACK, bevel=0.005))
    P.append(box("lower", 0, 0.045, -0.020, 0.038, 0.200, 0.028, M_TAN, bevel=0.004))
    add_picatinny_rail(P, 0, -0.040, 0.165, 0.040, slots=10)
    P.append(box("micro_dot", 0, 0.025, 0.056, 0.024, 0.042, 0.026, M_BLACK, bevel=0.003))
    P.append(cyl("ScopeLensMesh", 0, 0.046, 0.056, 0.010, 0.003, M_GLASS, verts=16))
    P.append(box("grip", 0, -0.028, -0.078, 0.030, 0.042, 0.100, M_TAN, bevel=0.006, rot=(-16, 0, 0)))
    P.append(box("foregrip", 0, 0.125, -0.068, 0.024, 0.028, 0.078, M_BLACK, bevel=0.005, rot=(8, 0, 0)))
    # Side-folded skeleton stock + hinge
    P.append(box("stock_hinge", -0.022, -0.065, 0.006, 0.018, 0.026, 0.040, M_STEEL, bevel=0.003))
    P.append(box("stock_folded", -0.030, 0.040, 0.002, 0.012, 0.210, 0.024, M_BLACK, bevel=0.002))
    P.append(cyl("barrel", 0, 0.205, 0.014, 0.010, 0.065, M_STEEL, verts=16))
    join(P, "MP9")
    join([box("charging_r", 0.018, -0.045, 0.022, 0.020, 0.020, 0.014, M_STEEL, bevel=0.002)], "Bolt")
    join([box("mag_ext", 0, -0.036, -0.140, 0.022, 0.034, 0.155, M_BLACK, bevel=0.002, rot=(-15, 0, 0))], "Mag")
    add_rifle_hands(hr_pos=(0.026, -0.045, -0.078), hl_pos=(-0.018, 0.125, -0.068))
    empty("Muzzle", 0, 0.240, 0.014)
    empty("Eject", 0.025, 0.055, 0.020)
    export("cs2_mp9")


def build_mac10():
    reset()
    P = []
    # Iconic stamped steel box body
    P.append(box("recv_box", 0, 0.045, 0.006, 0.044, 0.235, 0.064, M_STEEL, bevel=0.003))
    P.append(box("sight_r", 0, -0.055, 0.044, 0.022, 0.018, 0.014, M_BLACK, bevel=0.002))
    P.append(box("sight_f", 0, 0.145, 0.044, 0.010, 0.014, 0.014, M_BLACK, bevel=0.001))
    # Rear wire stock + shoulder loop
    for sx in (-1, 1):
        P.append(cyl(f"wire_{sx}", sx * 0.018, -0.145, 0.0, 0.004, 0.160, M_STEEL_L, verts=10))
    P.append(box("wire_butt", 0, -0.228, -0.022, 0.042, 0.008, 0.058, M_STEEL_L, bevel=0.002))
    # Pistol grip housing
    P.append(box("grip", 0, 0.015, -0.068, 0.032, 0.044, 0.094, M_BLACK, bevel=0.004, rot=(-8, 0, 0)))
    # Front tactical hand strap
    P.append(box("strap_loop", 0, 0.135, -0.045, 0.024, 0.020, 0.045, M_TAN, bevel=0.003))
    P.append(cyl("barrel", 0, 0.195, 0.008, 0.012, 0.075, M_BLACK, verts=16))
    P.append(cyl("thread_collar", 0, 0.222, 0.008, 0.0145, 0.028, M_STEEL_L, verts=16))
    join(P, "MAC10")
    join([cyl("knob_top", 0, 0.055, 0.048, 0.010, 0.018, M_STEEL, axis="Z", verts=14)], "Bolt")
    join([box("mag_stick", 0, 0.010, -0.150, 0.023, 0.036, 0.175, M_STEEL_L, bevel=0.002, rot=(-8, 0, 0))], "Mag")
    add_rifle_hands(hr_pos=(0.026, 0.0, -0.068), hl_pos=(-0.018, 0.130, -0.052))
    empty("Muzzle", 0, 0.242, 0.008)
    empty("Eject", 0.026, 0.065, 0.012)
    export("cs2_mac10")


# ============================================================
# SHOTGUNS (Nova, XM1014)
# ============================================================

def build_nova():
    reset()
    P = []
    P.append(box("recv", 0, 0.030, 0.004, 0.040, 0.210, 0.054, M_STEEL, bevel=0.006, seg=3))
    P.append(box("eject_port", 0.020, 0.055, 0.010, 0.004, 0.065, 0.018, M_BLACK))
    P.append(box("tguard", 0, -0.005, -0.036, 0.012, 0.066, 0.026, M_BLACK, bevel=0.003))
    P.append(box("trigger", 0, 0.0, -0.026, 0.006, 0.005, 0.018, M_STEEL))
    # Sculpted walnut monte-carlo shotgun stock curving cleanly into grip wrist
    P.append(loft("stock_wood", [ring_xz(y, hw, zt, zb, rt=0.011, rb=0.011) for (y, hw, zt, zb) in (
        (-0.065, 0.017, 0.018, -0.032), (-0.115, 0.017, -0.006, -0.064), (-0.195, 0.018, 0.002, -0.088),
        (-0.295, 0.020, -0.010, -0.108), (-0.365, 0.021, -0.016, -0.122))], M_WOOD))
    P.append(box("buttpad", 0, -0.372, -0.068, 0.044, 0.018, 0.112, M_RUBBER, bevel=0.005))
    # Full barrel + under-barrel magazine tube + front clamp + bead sight
    P.append(cyl("barrel", 0, 0.450, 0.018, 0.013, 0.650, M_BLACK, verts=18))
    P.append(cyl("mag_tube", 0, 0.425, -0.012, 0.0125, 0.590, M_STEEL, verts=18))
    P.append(box("tube_clamp", 0, 0.675, 0.003, 0.029, 0.020, 0.054, M_BLACK, bevel=0.003))
    P.append(sphere("bead_sight", 0, 0.765, 0.034, 0.003, M_BRASS))
    join(P, "Nova")
    join([box("bolt_plate", 0.020, 0.055, 0.010, 0.004, 0.060, 0.015, M_CHROME)], "Bolt")
    # Grooved Pump forend + HandL attached properly!
    pp = [cyl("pump_core", 0, 0.285, -0.012, 0.023, 0.185, M_WOOD, verts=18, bevel=0.004)]
    for i in range(9):
        pp.append(cyl(f"pump_groove_{i}", 0, 0.210 + i * 0.019, -0.012, 0.0242, 0.007, M_BLACK, verts=18))
    join(pp, "Pump")
    HR = GRIP_R((0.028, -0.112, -0.044))
    grip_hand_r(HR)
    arm_from("ArmR", HR, GRIP_F, (0.14, -0.36, -0.28), B=GRIP_B)
    HL = (-0.016, 0.285, -0.048)
    support_hand_l(HL)
    arm_from("ArmL", HL, F_SUPPORT, (-0.20, 0.15, -0.30), B=SUPPORT_B)
    empty("Muzzle", 0, 0.780, 0.018)
    empty("Eject", 0.028, 0.055, 0.018)
    export("cs2_nova")


def build_xm1014():
    reset()
    P = []
    P.append(box("recv", 0, 0.040, 0.008, 0.042, 0.235, 0.054, M_STEEL, bevel=0.005, seg=3))
    add_picatinny_rail(P, 0, -0.040, 0.145, 0.039, slots=9)
    P.append(box("ghost_ring", 0, -0.048, 0.050, 0.022, 0.014, 0.018, M_BLACK, bevel=0.002))
    P.append(box("grip", 0, -0.058, -0.066, 0.032, 0.046, 0.102, M_RUBBER, bevel=0.006, rot=(-18, 0, 0)))
    P.append(cyl("stock_tube", 0, -0.195, 0.002, 0.016, 0.220, M_BLACK, verts=16))
    P.append(box("stock_cheek", 0, -0.255, 0.024, 0.038, 0.145, 0.044, M_BLACK, bevel=0.007))
    P.append(box("buttpad", 0, -0.320, -0.026, 0.044, 0.018, 0.120, M_RUBBER, bevel=0.005))
    P.append(cyl("handguard", 0, 0.275, 0.004, 0.025, 0.220, M_BLACK, verts=18, bevel=0.003))
    P.append(cyl("barrel", 0, 0.450, 0.018, 0.013, 0.590, M_BLACK, verts=18))
    P.append(cyl("mag_tube", 0, 0.430, -0.012, 0.0125, 0.540, M_STEEL_L, verts=18))
    P.append(box("clamp", 0, 0.640, 0.004, 0.030, 0.024, 0.056, M_BLACK, bevel=0.003))
    P.append(box("fs", 0, 0.720, 0.038, 0.008, 0.018, 0.018, M_BLACK))
    P.append(box("trit_f", 0, 0.720, 0.048, 0.004, 0.004, 0.005, M_TRITIUM))
    join(P, "XM1014")
    join([cyl("bolt_handle", 0.028, 0.068, 0.012, 0.006, 0.026, M_STEEL, axis="X", verts=12)], "Bolt")
    add_rifle_hands(hr_pos=(0.028, -0.074, -0.074), hl_pos=(-0.016, 0.265, -0.046))
    empty("Muzzle", 0, 0.750, 0.018)
    empty("Eject", 0.028, 0.068, 0.018)
    export("cs2_xm1014")


# ============================================================
# PISTOLS + TASER (Deagle, USP-S, Glock, P250, Five-Seven, Tec-9, Zeus)
# ============================================================

def build_deagle():
    reset()
    P = []
    # Massive brushed chrome polygonal Desert Eagle lower + fixed front barrel + Picatinny rib
    P.append(box("frame", 0, 0.025, -0.008, 0.030, 0.165, 0.024, M_CHROME, bevel=0.003))
    P.append(box("dust_cover", 0, 0.145, -0.006, 0.028, 0.115, 0.020, M_CHROME, bevel=0.003))
    P.append(box("barrel_fixed", 0, 0.125, 0.022, 0.032, 0.160, 0.036, M_CHROME, bevel=0.005, seg=2))
    add_picatinny_rail(P, 0, 0.055, 0.195, 0.042, w=0.022, slots=8)
    P.append(box("fs", 0, 0.194, 0.048, 0.005, 0.014, 0.010, M_BLACK))
    P.append(box("beavertail", 0, -0.062, 0.002, 0.026, 0.026, 0.014, M_CHROME, bevel=0.003))
    P.append(box("tguard", 0, 0.035, -0.032, 0.012, 0.052, 0.005, M_CHROME, bevel=0.001))
    P.append(box("tguard_f", 0, 0.058, -0.020, 0.012, 0.006, 0.024, M_CHROME, bevel=0.001))
    P.append(box("trigger", 0, 0.030, -0.020, 0.005, 0.006, 0.016, M_BLACK, rot=(14, 0, 0)))
    P.append(loft("grip", [ring_xy(cy, cz, w, d, r=0.006) for (cy, cz, w, d) in (
        (-0.026, -0.024, 0.018, 0.026), (-0.038, -0.066, 0.019, 0.027), (-0.050, -0.108, 0.020, 0.028))], M_RUBBER))
    join(P, "Deagle_Frame")

    # Separate rear reciprocating slide
    sp = [box("slide", 0, -0.006, 0.024, 0.034, 0.096, 0.036, M_CHROME, bevel=0.004),
          box("rear_sight", 0, -0.048, 0.046, 0.020, 0.012, 0.010, M_BLACK, bevel=0.001)]
    for i in range(6):
        for sx in (-1, 1):
            sp.append(box(f"ser_{sx}_{i}", sx * 0.017, -0.045 + i * 0.006, 0.024, 0.002, 0.003, 0.024, M_STEEL))
    join(sp, "Bolt")
    join([box("mag_base", 0, -0.052, -0.114, 0.036, 0.052, 0.012, M_CHROME, bevel=0.002, rot=(-16, 0, 0))], "Mag")
    add_pistol_hands(hr_pos=(0.028, -0.042, -0.072), two_hand=True)
    empty("Muzzle", 0, 0.210, 0.024)
    empty("Eject", 0.024, 0.028, 0.028)
    export("cs2_deagle")


def build_pistol_base(name, slide_m, frame_m, has_silencer=False, tac_forward_mag=False):
    reset()
    P = []
    L_frame = 0.145
    L_slide = 0.178 if name != "cs2_fiveseven" else 0.198
    P.append(box("frame", 0, 0.035, -0.006, 0.028, L_frame, 0.022, frame_m, bevel=0.003))
    P.append(box("tguard", 0, 0.036, -0.028, 0.011, 0.046, 0.004, frame_m, bevel=0.001))
    P.append(box("tguard_f", 0, 0.057, -0.018, 0.011, 0.005, 0.022, frame_m, bevel=0.001))
    P.append(box("trigger", 0, 0.032, -0.018, 0.005, 0.006, 0.015, M_BLACK, rot=(14, 0, 0)))
    P.append(loft("grip", [ring_xy(cy, cz, w, d, r=0.006) for (cy, cz, w, d) in (
        (-0.022, -0.020, 0.0155, 0.023), (-0.034, -0.062, 0.0160, 0.024), (-0.046, -0.104, 0.0165, 0.025))], frame_m))
    P.append(cyl("barrel", 0, 0.060, 0.016, 0.0075, L_slide + (0.016 if has_silencer else 0.004), M_STEEL, verts=14))
    join(P, "Frame")

    sp = [box("slide_body", 0, 0.042, 0.018, 0.029, L_slide, 0.028, slide_m, bevel=0.004, seg=2),
          box("rear_sight", 0, -0.038, 0.036, 0.018, 0.010, 0.009, M_BLACK, bevel=0.001),
          box("front_sight", 0, 0.042 + L_slide * 0.45, 0.036, 0.004, 0.010, 0.009, M_BLACK)]
    if has_silencer:
        sp.append(box("trit_f", 0, 0.042 + L_slide * 0.45, 0.041, 0.003, 0.003, 0.004, M_TRITIUM))
    for i in range(6):
        for sx in (-1, 1):
            sp.append(box(f"ser_{sx}_{i}", sx * 0.0148, -0.032 + i * 0.0055, 0.018, 0.0018, 0.0025, 0.018, M_BLACK))
    join(sp, "Bolt")

    if tac_forward_mag:
        join([box("mag_fwd", 0, 0.095, -0.095, 0.024, 0.038, 0.145, M_STEEL, bevel=0.002, rot=(14, 0, 0))], "Mag")
    else:
        join([box("mag_pad", 0, -0.048, -0.112, 0.030, 0.046, 0.014, M_RUBBER, bevel=0.002, rot=(-16, 0, 0))], "Mag")

    if has_silencer:
        join([cyl("sup", 0, 0.228, 0.016, 0.0165, 0.165, M_BLACK, verts=20, bevel=0.002),
              cyl("sup_col", 0, 0.145, 0.016, 0.0175, 0.016, M_STEEL, verts=20)], "Silencer")

    add_pistol_hands(hr_pos=(0.026, -0.038, -0.068), two_hand=True)
    empty("Muzzle", 0, 0.312 if has_silencer else (0.048 + L_slide * 0.5), 0.016)
    empty("Eject", 0.022, 0.042, 0.022)
    export(name)


def build_tec9():
    reset()
    P = []
    # Perforated barrel cooling shroud + tubular upper
    P.append(box("lower", 0, 0.025, -0.012, 0.034, 0.175, 0.034, M_BLACK, bevel=0.004))
    P.append(box("grip", 0, -0.034, -0.068, 0.030, 0.042, 0.095, M_BLACK, bevel=0.006, rot=(-18, 0, 0)))
    P.append(cyl("upper", 0, 0.015, 0.016, 0.019, 0.180, M_STEEL, verts=18))
    P.append(cyl("shroud", 0, 0.168, 0.016, 0.0175, 0.140, M_BLACK, verts=18))
    for i in range(4):
        for sx in (-1, 1):
            P.append(cyl(f"hole_{sx}_{i}", sx * 0.017, 0.125 + i * 0.028, 0.016, 0.006, 0.004, M_RUBBER, axis="X", verts=10))
    P.append(cyl("barrel", 0, 0.245, 0.016, 0.0085, 0.055, M_STEEL, verts=14))
    join(P, "Tec9")
    join([cyl("bolt_handle", -0.024, 0.045, 0.016, 0.005, 0.024, M_CHROME, axis="X", verts=10)], "Bolt")
    join([box("mag_fwd", 0, 0.088, -0.090, 0.024, 0.036, 0.145, M_STEEL_L, bevel=0.002, rot=(10, 0, 0))], "Mag")
    add_pistol_hands(hr_pos=(0.026, -0.042, -0.068), two_hand=True)
    empty("Muzzle", 0, 0.275, 0.016)
    empty("Eject", 0.024, 0.045, 0.020)
    export("cs2_tec9")


def build_zeus():
    reset()
    P = []
    P.append(box("housing", 0, 0.025, 0.008, 0.032, 0.145, 0.040, M_YELLOW, bevel=0.005))
    P.append(box("cartridge", 0, 0.105, 0.006, 0.030, 0.026, 0.038, M_BLACK, bevel=0.003))
    P.append(box("grip", 0, -0.022, -0.058, 0.028, 0.040, 0.088, M_RUBBER, bevel=0.006, rot=(-16, 0, 0)))
    P.append(box("lcd_status", 0, -0.049, 0.014, 0.018, 0.003, 0.014, M_TRITIUM))
    for sx in (-1, 1):
        P.append(cyl(f"prong_{sx}", sx * 0.008, 0.125, 0.010, 0.0025, 0.020, M_CHROME, verts=10))
    join(P, "Zeus")
    add_pistol_hands(hr_pos=(0.026, -0.032, -0.058), two_hand=False)
    empty("Muzzle", 0, 0.135, 0.010)
    empty("Eject", 0.0, 0.0, 0.0)
    export("cs2_zeus")


# ============================================================
# GRENADES (HE, Flashbang, Smoke, Molotov)
# ============================================================

def add_grenade_hands():
    hr_pos = (0.020, -0.010, -0.018)
    hand("HandR", hr_pos, F=(0.0, 0.65, 0.76), B=(0.94, 0.30, -0.15), right=True, curl=1.08, thumb=THUMB_OPEN, scale=0.92)
    arm_from("ArmR", hr_pos, (0.0, 0.65, 0.76), (0.14, -0.28, -0.26), B=(0.94, 0.30, -0.15))
    hl_pos = (-0.058, 0.022, 0.022)
    hand("HandL", hl_pos, F=(0.86, 0.42, -0.28), B=(-0.38, 0.45, 0.80), right=False, curl=0.85, thumb=THUMB_SIDE, scale=0.90)
    arm_from("ArmL", hl_pos, (0.86, 0.42, -0.28), (-0.18, -0.20, -0.28), B=(-0.38, 0.45, 0.80))


def build_grenade(kind: str):
    reset()
    P = []
    if kind == "hegrenade":
        P.append(sphere("he_body", 0, 0.0, -0.008, 0.036, M_GRENADE, sx=0.96, sy=0.96, sz=1.18, segs=18, rings=12))
        P.append(cyl("collar", 0, 0.0, 0.040, 0.014, 0.022, M_STEEL, axis="Z", verts=16))
        P.append(box("spoon", 0.026, 0.0, 0.012, 0.012, 0.014, 0.068, M_STEEL_L, bevel=0.002, rot=(0, -14, 0)))
    elif kind == "flashbang":
        P.append(cyl("can", 0, 0.0, -0.004, 0.025, 0.105, M_STEEL_L, axis="Z", verts=22))
        P.append(cyl("band", 0, 0.0, 0.010, 0.0255, 0.022, M_BLUE_B, axis="Z", verts=22))
        P.append(cyl("fuse", 0, 0.0, 0.056, 0.013, 0.018, M_STEEL, axis="Z", verts=16))
        P.append(box("spoon", 0.024, 0.0, 0.018, 0.010, 0.014, 0.078, M_BLACK, bevel=0.002, rot=(0, -8, 0)))
    elif kind == "smoke":
        P.append(cyl("can", 0, 0.0, -0.010, 0.029, 0.125, M_STEEL, axis="Z", verts=22))
        P.append(cyl("band", 0, 0.0, 0.012, 0.0295, 0.024, M_GREEN_B, axis="Z", verts=22))
        P.append(cyl("fuse", 0, 0.0, 0.060, 0.014, 0.018, M_STEEL_L, axis="Z", verts=16))
        P.append(box("spoon", 0.028, 0.0, 0.020, 0.011, 0.014, 0.082, M_STEEL_L, bevel=0.002, rot=(0, -8, 0)))
    elif kind == "molotov":
        secs = [
            ring((0, 0, -0.090), (1, 0, 0), (0, 1, 0), oval(0.032, 0.032, 18)),
            ring((0, 0, -0.010), (1, 0, 0), (0, 1, 0), oval(0.033, 0.033, 18)),
            ring((0, 0, 0.025), (1, 0, 0), (0, 1, 0), oval(0.024, 0.024, 18)),
            ring((0, 0, 0.055), (1, 0, 0), (0, 1, 0), oval(0.013, 0.013, 18)),
            ring((0, 0, 0.095), (1, 0, 0), (0, 1, 0), oval(0.014, 0.014, 18)),
        ]
        P.append(loft("bottle", secs, M_AMBER_G))
        P.append(cyl("wick_rag", 0, 0.0, 0.108, 0.014, 0.048, M_CLOTH, axis="Z", verts=14, r2=0.019, rot=(8, 12, 0)))

    join(P, f"Nade_{kind}")
    if kind != "molotov":
        join([torus("pin_ring", -0.020, 0.0, 0.048, 0.013, 0.0022, M_BRASS, axis="Y", segs=18)], "Pin", origin_zero=True)
    add_grenade_hands()
    empty("Muzzle", 0, 0.0, 0.135 if kind == "molotov" else 0.065)
    empty("Eject", 0, 0, 0)
    export(f"cs2_{kind}")


def main() -> None:
    # Rifles (6)
    build_m4(silenced=False)
    build_m4(silenced=True)
    build_galil()
    build_famas()
    build_aug()
    build_sg553()
    # Sniper (1)
    build_ssg08()
    # SMGs (3)
    build_p90()
    build_mp9()
    build_mac10()
    # Shotguns (2)
    build_nova()
    build_xm1014()
    # Pistols + Taser (7)
    build_deagle()
    build_pistol_base("cs2_usps", M_STEEL, M_BLACK, has_silencer=True)
    build_pistol_base("cs2_glock", M_STEEL, M_RUBBER, has_silencer=False)
    build_pistol_base("cs2_p250", M_STEEL_L, M_BLACK, has_silencer=False)
    build_pistol_base("cs2_fiveseven", M_BLACK, M_TAN, has_silencer=False)
    build_tec9()
    build_zeus()
    # Grenades (4)
    for g in ("hegrenade", "flashbang", "smoke", "molotov"):
        build_grenade(g)
    print("All 23 additional CS2 weapon & grenade GLBs built cleanly!")


if __name__ == "__main__":
    main()
