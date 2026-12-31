import 'dart:async';

enum SshIssue {
  invalidSettings,
  invalidKey,
  authentication,
  hostKeyChanged,
  hostKeyRejected,
  network,
  timeout,
  cancelled,
  commandFailed,
  outputLimit,
  invalidInventory,
  unsupportedOs,
  disconnected,
  trustSaveFailed,
  agentUnavailable,
  invalidJumpRoute,
  jumpHostKeyChanged,
  sudoPasswordRequired,
  sudoAuthenticationFailed,
  sudoDenied,
  sudoUnavailable,
  sudoTerminalRequired,
  invalidSudoPassword,
}

final class SshFailure implements Exception {
  const SshFailure(this.issue);
  final SshIssue issue;
  @override
  String toString() => 'SshFailure(${issue.name})';
}

final class CancellationToken {
  bool _cancelled = false;
  final _listeners = <void Function()>{};
  bool get isCancelled => _cancelled;
  void cancel() {
    if (isCancelled) return;
    _cancelled = true;
    final listeners = List.of(_listeners);
    _listeners.clear();
    for (final listener in listeners) {
      listener();
    }
  }

  void check() {
    if (isCancelled) throw const SshFailure(SshIssue.cancelled);
  }

  Future<T> bind<T>(Future<T> work) {
    final result = Completer<T>();
    void cancel() {
      if (!result.isCompleted) {
        result.completeError(const SshFailure(SshIssue.cancelled));
      }
    }

    if (isCancelled) {
      cancel();
    } else {
      _listeners.add(cancel);
    }
    // Remove completed operations so the token does not retain key material,
    // sockets or old inventories until the whole SSH session ends.
    unawaited(
      work.then(
        (value) {
          _listeners.remove(cancel);
          if (!result.isCompleted) result.complete(value);
        },
        onError: (Object error, StackTrace stack) {
          _listeners.remove(cancel);
          if (!result.isCompleted) result.completeError(error, stack);
        },
      ),
    );
    return result.future;
  }
}
