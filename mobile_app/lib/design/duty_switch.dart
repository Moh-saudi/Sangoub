import 'package:flutter/material.dart';

import 'icons.dart';
import 'scope.dart';
import 'tokens.dart';

/// The big switch a courier starts and ends the day with: it can be read and
/// pressed on a moving scooter.
class DutySwitch extends StatelessWidget {
  const DutySwitch({
    super.key,
    required this.on,
    required this.label,
    this.busy = false,
    this.onChanged,
  });

  final bool on;
  final bool busy;
  final String label;

  /// Null while it cannot be changed.
  final ValueChanged<bool>? onChanged;

  static const _width = 104.0;
  static const _height = 52.0;

  @override
  Widget build(BuildContext context) {
    final time = context.motion(280);
    final enabled = onChanged != null && !busy;
    return Semantics(
      container: true,
      toggled: on,
      enabled: enabled,
      label: label,
      excludeSemantics: true,
      onTap: enabled ? () => onChanged!(!on) : null,
      child: GestureDetector(
        onTap: enabled ? () => onChanged!(!on) : null,
        child: AnimatedOpacity(
          duration: time,
          opacity: onChanged == null ? 0.5 : 1,
          child: AnimatedContainer(
            duration: time,
            width: _width,
            height: _height,
            padding: const EdgeInsets.all(Gap.xs),
            decoration: BoxDecoration(
              borderRadius: Corner.round,
              color: on ? Palette.success : Palette.line,
            ),
            child: Stack(
              alignment: Alignment.center,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    Icon(
                      AppIcons.pause,
                      size: 20,
                      color: on ? Palette.successSoft : Palette.muted,
                    ),
                    Icon(
                      AppIcons.navigation,
                      size: 20,
                      color: on ? Palette.successSoft : Palette.muted,
                    ),
                  ],
                ),
                AnimatedAlign(
                  duration: time,
                  curve: Curves.easeOutBack,
                  alignment: on
                      ? AlignmentDirectional.centerEnd
                      : AlignmentDirectional.centerStart,
                  child: Container(
                    width: 50,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(
                      color: Palette.surface,
                      borderRadius: Corner.round,
                      boxShadow: [
                        BoxShadow(
                          color: Palette.shade,
                          blurRadius: 4,
                          offset: Offset(0, 1),
                        ),
                      ],
                    ),
                    child: busy
                        ? const SizedBox.square(
                            dimension: 20,
                            child: CircularProgressIndicator(strokeWidth: 2.5),
                          )
                        : AnimatedSwitcher(
                            duration: time,
                            child: Icon(
                              on ? AppIcons.navigation : AppIcons.pause,
                              key: ValueKey(on),
                              size: 22,
                              color: on ? Palette.success : Palette.ink,
                            ),
                          ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
