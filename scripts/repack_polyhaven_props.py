#!/usr/bin/env python3
"""
Normalize, decimate for 60+ FPS WebGL budgets, and repackage CC0 Poly Haven
1K glTF prop bundles into compact self-contained WebP GLB files in
packages/client/public/models/props/.
Run: blender --background --python scripts/repack_polyhaven_props.py
"""

from __future__ import annotations

from pathlib import Path
import bpy
import mathutils

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "packages" / "client" / "public" / "models" / "props"
SCRATCH = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/"
    "jetski_remote_agents_3p_devbox/dc0fd8df-6a99-4f9c-9782-4f430aef82d0/scratch"
)

# (polyhaven_id, out_glb_name, target_decimate_ratio)
TARGETS = [
    ("wooden_crate_01", "wooden_crate_01.glb", 0.25),
    ("wooden_military_crate", "wooden_military_crate.glb", 0.09),
    ("Barrel_01", "barrel_01.glb", 0.40),
    ("concrete_road_barrier", "concrete_road_barrier.glb", 0.035),
    ("flood_lights", "flood_lights.glb", 0.05),
    ("ammo_box", "ammo_box.glb", 0.20),
]


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def normalize_and_export(src_dir: Path, out_glb: Path, decimate_ratio: float) -> None:
    clear_scene()
    gltfs = list(src_dir.glob("*.gltf"))
    if not gltfs:
        raise RuntimeError(f"No .gltf found in {src_dir}")
    bpy.ops.import_scene.gltf(filepath=str(gltfs[0]))

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh in {gltfs[0]}")

    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    total_verts_before = 0
    for o in meshes:
        total_verts_before += len(o.data.vertices)
        for corner in o.bound_box:
            wc = o.matrix_world @ mathutils.Vector(corner)
            min_x = min(min_x, wc.x)
            min_y = min(min_y, wc.y)
            min_z = min(min_z, wc.z)
            max_x = max(max_x, wc.x)
            max_y = max(max_y, wc.y)
            max_z = max(max_z, wc.z)

    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)

    roots = [o for o in bpy.context.scene.objects if o.parent is None]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= min_z

    bpy.context.view_layer.update()

    # Make shared mesh datablocks single-user before decimation + join
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if decimate_ratio < 0.99:
        for o in meshes:
            if len(o.data.polygons) > 120:
                mod = o.modifiers.new("dec", "DECIMATE")
                mod.ratio = decimate_ratio
                mod.use_collapse_triangulate = True

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.convert(target="MESH")
    if len(meshes) > 1:
        bpy.ops.object.join()

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    export_kwargs = dict(
        filepath=str(out_glb),
        export_format="GLB",
        export_apply=True,
        export_yup=True,
    )
    try:
        bpy.ops.export_scene.gltf(export_image_format="WEBP", export_image_quality=72, **export_kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(**export_kwargs)

    size_kb = out_glb.stat().st_size / 1024.0
    print(f"Exported {out_glb.name}: {size_kb:.1f} KB (raw verts={total_verts_before}, decimate={decimate_ratio})")


def main() -> None:
    for ph_id, out_name, ratio in TARGETS:
        normalize_and_export(SCRATCH / f"ph_{ph_id}", OUT_DIR / out_name, ratio)


if __name__ == "__main__":
    main()
