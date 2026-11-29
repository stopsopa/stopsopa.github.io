# Documentation header - should be skipped

This is arbitrary markdown commentary and should be ignored by parser.

<!-- prettier-ignore-start -->
[plain link](./src/one.txt) -> [target one](./dest/one.txt)

Random note between lines

"src/spaced dir/file two.txt" -> [target two]("dest/spaced dir/file two.txt")
<!-- prettier-ignore-end -->

- list item to ignore
- another list item to ignore

<!-- prettier-ignore-start -->
./src/three.txt -> dest/three.txt

[label only with spaces](./src/four.txt) -> ./dest/four.txt
<!-- prettier-ignore-end -->

# Another heading

<!-- prettier-ignore-start -->
./src/five.txt -> [label five](./dest/nested/deep/five.txt)
<!-- prettier-ignore-end -->
