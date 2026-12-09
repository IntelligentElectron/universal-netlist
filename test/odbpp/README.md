# ODB++ test data

`matrix.Z` and `clear.Z` are the output of the system's `compress` for the two plain
files beside them (`compress -c matrix`, `compress -b 12 -c clear`), and `uncompress`
reads each back to its plain file. They test the reader's `.Z` decoder: `matrix` is a
job's own matrix file, and `clear` is long and uneven enough that `compress` empties its
table on the way, which the decoder must follow.
