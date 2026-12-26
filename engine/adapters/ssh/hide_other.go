//go:build !windows

package ssh

import "os/exec"

func hide(*exec.Cmd) {}
