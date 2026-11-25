# Vigil: load the QNX SDP 8.0 environment into a bash shell (Git Bash on Windows).
# Usage:  source ./env.sh      (override SDP location with QNX_SDP=/path)
QNX_SDP="${QNX_SDP:-/d/qnx800}"
export QNX_BASE="$QNX_SDP"
export QNX_TARGET="$QNX_SDP/target/qnx"
export QNX_HOST="$QNX_SDP/host/win64/x86_64"
export QNX_CONFIGURATION_EXCLUSIVE="$USERPROFILE/.qnx"
export QNX_CONFIGURATION="$QNX_CONFIGURATION_EXCLUSIVE"
export PATH="/usr/bin:$QNX_HOST/usr/bin:$QNX_SDP/host/common/bin:/c/Program Files/qemu:$PATH"
export PYTHONDONTWRITEBYTECODE=1
