#!/bin/bash
# Quick server restart helper script
# Usage: ./restart-server.sh

echo "🔄 Stopping server..."
FALLBACK_KILLED=0
# Find PID listening on port 3500 and kill it. Fall back to pgrep because
# lsof can be unavailable/restricted in some sandboxes.
PID=$(lsof -ti :3500 2>/dev/null)
if [ -z "$PID" ]; then
    for candidate in $(pgrep -f "node server.js" 2>/dev/null); do
        if [ "$(readlink /proc/$candidate/cwd 2>/dev/null)" = "$(pwd)" ]; then
            PID=$candidate
            break
        fi
    done
fi
if [ -z "$PID" ] && curl -s -o /dev/null --max-time 2 http://localhost:3500/; then
    # Last resort: the port is serving but its PID is hidden from lsof/proc.
    # Kill exact "node server.js" processes, which is how this repo starts.
    CANDIDATES=$(pgrep -f "^node server\.js$" 2>/dev/null)
    if [ -n "$CANDIDATES" ]; then
        echo "   Killing fallback process(es): $CANDIDATES"
        kill -9 $CANDIDATES
        sleep 1
        PID=""
        FALLBACK_KILLED=1
    fi
fi
if [ -n "$PID" ]; then
    echo "   Killing process $PID..."
    kill -9 $PID
    sleep 1
else
    if [ "$FALLBACK_KILLED" = "1" ]; then
        echo "   Stopped server via fallback"
    else
        echo "   No server found on port 3500"
    fi
fi

echo "✅ Starting server..."
node server.js
