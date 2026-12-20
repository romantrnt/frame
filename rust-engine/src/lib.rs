//! FRAME's small, deterministic recommendation scorer.
//!
//! All computation stays on the viewer's device. The plain C ABI keeps the
//! browser bundle free of wasm-bindgen or JavaScript runtime dependencies.

/// Returns a 0–99 affinity score. `rating_tenths` is a 0–100 integer.
#[no_mangle]
pub extern "C" fn score_match(
    genre_overlap: i32,
    is_favorite: i32,
    rating_tenths: i32,
    seed: i32,
) -> i32 {
    let overlap = genre_overlap.clamp(0, 3);
    let favorite = if is_favorite != 0 { 10 } else { 0 };
    let rating = rating_tenths.clamp(0, 100) / 5;
    let discovery = seed.rem_euclid(7);
    (30 + overlap * 12 + favorite + rating + discovery).min(99)
}

#[cfg(test)]
mod tests {
    use super::score_match;

    #[test]
    fn known_scores_and_input_limits() {
        assert_eq!(score_match(2, 1, 88, 0), 81);
        assert_eq!(score_match(3, 1, 100, 6), 99);
        assert_eq!(score_match(-4, 0, -100, 0), 30);
        assert_eq!(score_match(99, 1, 999, -1), 99);
    }

    #[test]
    fn favors_matching_genres_and_saved_titles() {
        assert!(score_match(2, 0, 80, 2) > score_match(1, 0, 80, 2));
        assert!(score_match(1, 1, 80, 2) > score_match(1, 0, 80, 2));
    }
}
