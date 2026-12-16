#!/usr/bin/env python3
"""
Merge all 27 individual CS2 weapon & grenade GLBs into a single deduplicated
pack GLB (`cs2_weapons_pack.glb`) so swapping or buying any weapon in-match
requires zero additional network fetches.
Run: blender --background --python scripts/pack_weapons_glb.py
"""

from __future__ import annotations

import re
from pathlib import Path
import bpy

REPO_ROOT = Path(__file__).resolve().parent.parent
WEAPONS_DIR = REPO_ROOT / "packages" / "client" / "public" / "models" / "weapons"
OUT_PATH = WEAPONS_DIR / "cs2_weapons_pack.glb"
HAND_BASES = {"HandR", "ArmR", "HandL", "ArmL"}


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def base_name(name: str) -> str:
    return re.sub(r"\.\d+$", "", name)


def main() -> None:
    clear_scene()
    glb_files = sorted(
        p for p in WEAPONS_DIR.glob("cs2_*.glb") if p.name != "cs2_weapons_pack.glb"
    )
    if not glb_files:
        raise RuntimeError(f"No cs2_*.glb files found in {WEAPONS_DIR}")

    mat_cache: dict[str, bpy.types.Material] = {}
    mesh_cache: dict[tuple, bpy.types.Mesh] = {}
    dedup_meshes = 0
    dedup_mats = 0

    for glb_path in glb_files:
        weapon_id = glb_path.stem
        before_objs = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(glb_path))
        new_objs = [o for o in bpy.data.objects if o not in before_objs]

        root_empty = bpy.data.objects.new(f"WEAPON_{weapon_id}", None)
        bpy.context.scene.collection.objects.link(root_empty)

        for o in new_objs:
            if o.parent is None:
                o.parent = root_empty
                o.matrix_parent_inverse.identity()

        # Deduplicate shared materials and identical gloved hand/arm meshes across all 27 weapons
        for o in new_objs:
            if o.type != "MESH" or o.data is None:
                continue
            b_obj = base_name(o.name)
            mesh = o.data

            # Deduplicate materials by base name so glTF exports clean shared PBR materials
            for idx, mat in enumerate(list(mesh.materials)):
                if mat is None:
                    continue
                b_mat = base_name(mat.name)
                canon_mat = mat_cache.get(b_mat)
                if canon_mat is None:
                    mat.name = b_mat
                    mat_cache[b_mat] = mat
                elif mat != canon_mat:
                    mesh.materials[idx] = canon_mat
                    dedup_mats += 1

            # Deduplicate identical gloved hand & sleeve meshes across the 27 weapons
            if b_obj in HAND_BASES and len(mesh.vertices) > 0:
                v0 = mesh.vertices[0].co
                key = (
                    b_obj,
                    len(mesh.vertices),
                    len(mesh.polygons),
                    round(v0.x, 3),
                    round(v0.y, 3),
                    round(v0.z, 3),
                )
                canon_mesh = mesh_cache.get(key)
                if canon_mesh is None:
                    mesh_cache[key] = mesh
                elif mesh != canon_mesh:
                    old_mesh = mesh
                    o.data = canon_mesh
                    dedup_meshes += 1
                    if old_mesh.users == 0:
                        bpy.data.meshes.remove(old_mesh)

    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(col):
            if item.users == 0:
                col.remove(item)

    bpy.context.view_layer.update()
    export_kwargs = dict(
        filepath=str(OUT_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
    )
    try:
        bpy.ops.export_scene.gltf(export_image_format="WEBP", export_image_quality=75, **export_kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(**export_kwargs)

    size_mb = OUT_PATH.stat().st_size / (1024.0 * 1024.0)
    print(
        f"Packed {len(glb_files)} weapons -> {OUT_PATH.name} ({size_mb:.2f} MB), "
        f"dedup_meshes={dedup_meshes}, dedup_mats={dedup_mats}"
    )


if __name__ == "__main__":
    main()
