# Runs the emulator checks one after the other, also after one failed.
#   bash run_checks.sh <app.apk> [names…]    all of them without names
apk=$1
shift
here=$(dirname "$0")
failed=
for name in ${@:-keyboard house app talk tasks today screen capture skills widget sync messages}; do
  python3 "$here/${name}_check.py" "$apk" || failed="$failed $name"
done
[ -z "$failed" ] || { echo "FAILED:$failed"; exit 1; }
