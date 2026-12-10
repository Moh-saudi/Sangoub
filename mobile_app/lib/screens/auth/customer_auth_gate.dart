import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../providers/auth_provider.dart';
import 'login_screen.dart';

/// Return to the requesting page without replacing the customer's root shell.
Future<bool> ensureCustomerSignIn(BuildContext context) async {
  final auth = context.read<AuthProvider>();
  if (auth.isAuthenticated) return true;
  await Navigator.of(context).push<void>(
    MaterialPageRoute(
      builder: (loginContext) => LoginScreen(
        onAuthenticated: () async {
          if (loginContext.mounted) Navigator.of(loginContext).pop();
        },
      ),
    ),
  );
  return context.mounted && auth.isAuthenticated;
}
