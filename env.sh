# Vigil: load the QNX SDP 8.0 environment into a bash shell (Git Bash on Windows).
# Usage:  source ./env.sh      (override SDP location with QNX_SDP=D:/qnx800)
# QNX host tools are native Windows programs, so QNX_* paths use Windows form (D:/...),
# while PATH uses the bash form (/d/...).
QNX_SDP="${QNX_SDP:-D:/qnx800}"
QNX_SDP="$(cygpath -m "$QNX_SDP")"
export QNX_BASE="$QNX_SDP"
export QNX_TARGET="$QNX_SDP/target/qnx"
export QNX_HOST="$QNX_SDP/host/win64/x86_64"
export QNX_CONFIGURATION_EXCLUSIVE="$(cygpath -m "$USERPROFILE")/.qnx"
export QNX_CONFIGURATION="$QNX_CONFIGURATION_EXCLUSIVE"
# /usr/bin first: the SDP ships its own head/tail that would otherwise shadow Git Bash's.
export PATH="/usr/bin:$(cygpath -u "$QNX_HOST")/usr/bin:$(cygpath -u "$QNX_SDP")/host/common/bin:/c/Program Files/qemu:$PATH"
export PYTHONDONTWRITEBYTECODE=1
