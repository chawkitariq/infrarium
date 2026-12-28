package program

import (
	"os/exec"
	"syscall"
)

// hide keeps a console window from flashing up.
func hide(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
