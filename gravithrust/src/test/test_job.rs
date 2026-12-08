use crate::test::helpers::repo_root;
use crate::test::helpers::set_job_by_path;
use crate::test::helpers::setup_simulation;
use glob::glob;
#[test]
fn test_job() {
    let mut g = setup_simulation();
    // The canonical jobs live in resources/job (the frontend copies them to
    // front/mining/job at build time).
    let pattern = repo_root()
        .join("resources/job/*.json")
        .to_string_lossy()
        .into_owned();
    for e in glob(&pattern).expect("Failed to read glob pattern") {
        let pathbuf = e.unwrap();
        let path = pathbuf.to_str().unwrap();
        println!("testing {}", path);
        match set_job_by_path(&mut g, path) {
            Ok(_) => {}
            Err(err) => {
                println!("error with {}", path);
                panic!("{}", err);
            }
        }
    }
}
