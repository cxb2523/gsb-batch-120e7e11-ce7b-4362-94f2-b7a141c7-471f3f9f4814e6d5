use crate::src::math_small::Vector;
use crate::src::math_small::rotate;
use anyhow::Result;
use convert_case::Case;
use convert_case::Casing;
use glob::glob;
// use serde::Deserialize;
// use serde::Serialize;
use std::fs;
use std::fs::File;
use std::io::Write;
use std::path::Path;

use super::gravitle_root;

// #[derive(Serialize, Deserialize)]
// pub struct Capacities {
//     pub hard: u32,
//     pub soft: u32,
// }
pub fn kind_generated_js(kinds: &[&String]) -> Result<(), std::io::Error> {
    let root = gravitle_root();
    writeln!(
        File::create(root.join("front/mining/kind_generated.js"))?,
        "{}",
        fs::read_to_string(root.join("resources/template/kind_generated.js"))
            .expect("Should have been able to read the file")
            .replace(
                "__KIND__",
                &kinds
                    .iter()
                    .enumerate()
                    .map(|(i, k)| {
                        format!(
                            "{}: {i},",
                            k.from_case(Case::Snake).to_case(Case::UpperCamel)
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n  "),
            )
            .replace(
                "__KINDS__",
                &kinds
                    .iter()
                    .map(|k| format!("{{label:'{k}'}},"))
                    .collect::<Vec<_>>()
                    .join("\n  "),
            ),
    )
}

pub fn kind_generated_wgsl(kinds: &[&String]) -> Result<(), std::io::Error> {
    let root = gravitle_root();
    writeln!(
        File::create(root.join("front/mining/webgpu/kind_generated.wgsl"))?,
        "{}",
        fs::read_to_string(root.join("resources/template/kind_generated.wgsl"))
            .expect("Should have been able to read the file")
            .replace(
                "__KINDS__",
                &kinds
                    .iter()
                    .enumerate()
                    .map(|(i, k)| format!(
                        "const KIND_{} = {i};",
                        k.from_case(Case::Snake).to_case(Case::UpperCamel)
                    ))
                    .collect::<Vec<_>>()
                    .join("\n"),
            ),
    )
}

pub fn disk_generated() -> Result<(), std::io::Error> {
    let root = gravitle_root();
    let triangles = 16;
    let triangles_f: f32 = triangles as f32;
    let mut vectors = vec![];
    let a = Vector { x: 0.0, y: 0.0 };
    let b = Vector { x: 1.0, y: 0.0 };
    for x in 0..triangles {
        let x_f: f32 = x as f32;
        let x2_f: f32 = (x + 1) as f32;
        vectors.push(a);
        vectors.push(rotate(a, b, 1.0 * x_f / triangles_f));
        vectors.push(rotate(a, b, 1.0 * x2_f / triangles_f));
    }
    writeln!(
        File::create(root.join("front/mining/webgpu/disk_generated.wgsl"))?,
        "{}",
        fs::read_to_string(root.join("resources/template/disk_generated.wgsl"))
            .expect("Should have been able to read the file")
            .replace("__POSITIONS_COUNT__", &format!("{}", vectors.len()))
            .replace(
                "__POSITIONS__",
                &vectors
                    .iter()
                    .map(|v| format!("vec2f( {},  {}),", v.x, v.y))
                    .collect::<Vec<_>>()
                    .join("\n    "),
            ),
    )
}
// pub fn code_wgsl() -> Result<(), std::io::Error> {
// let root = gravitle_root();
//     let code_generated = fs::read_to_string(root.join("resources/template/code_generated.wgsl"))?;
//     let disk_generated = fs::read_to_string(root.join("resources/templated/disk_generated.wgsl"))?;
//     let kind_generated_wgsl = fs::read_to_string(root.join("resources/templated/kind_generated.wgsl"))?;
//     let code = code_generated
//         .replace("//__DISK_GENERATED__//", &disk_generated)
//         .replace("//__KIND_GENERATED__//", &kind_generated_wgsl);
//     fs::write(root.join("front/mining/webgpu/code_generated.wgsl"), code)?;
//     Ok(())
// }
pub fn resources_generated() -> Result<(), std::io::Error> {
    let root = gravitle_root();
    let job_names = glob(&root.join("resources/job/*.json").to_string_lossy())
        .expect("Failed to read glob pattern")
        .map(|x| {
            let pathbuf = x.unwrap();
            let path = pathbuf.to_str().unwrap();
            let name = Path::new(&path).file_stem().unwrap();
            format!("'{}'", name.to_str().unwrap().to_owned())
        })
        .collect::<Vec<String>>()
        .join(",\n  ");
    let blueprint_names = glob(&root.join("resources/blueprint/*.yml").to_string_lossy())
        .expect("Failed to read glob pattern")
        .map(|x| {
            let pathbuf = x.unwrap();
            let path = pathbuf.to_str().unwrap();
            let name = Path::new(&path).file_stem().unwrap();
            format!("'{}'", name.to_str().unwrap().to_owned())
        })
        .collect::<Vec<String>>()
        .join(",\n  ");
    writeln!(
        File::create(root.join("front/mining/resources_generated.js"))?,
        "{}",
        fs::read_to_string(root.join("resources/template/resources_generated.js"))
            .expect("Should have been able to read the file")
            .replace("//__job_names__//", &job_names)
            .replace("//__blueprint_names__//", &blueprint_names)
    )
}
