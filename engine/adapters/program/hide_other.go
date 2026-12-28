//go:build !windows

package program

import "os/exec"

func hide(*exec.Cmd) {}
