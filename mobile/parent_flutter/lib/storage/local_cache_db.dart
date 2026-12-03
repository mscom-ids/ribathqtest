import 'dart:convert';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';
import '../models/parent_models.dart';

class CachedSectionRecord {
  final Map<String, dynamic> payload;
  final DateTime updatedAt;

  const CachedSectionRecord({
    required this.payload,
    required this.updatedAt,
  });
}

class LocalCacheDb {
  static const String _dbName = 'ribath_parent_cache.db';
  static const int _dbVersion = 1;

  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    return init();
  }

  Future<Database> init() async {
    if (_db != null) return _db!;
    final dbPath = await getDatabasesPath();
    final fullPath = p.join(dbPath, _dbName);

    _db = await openDatabase(
      fullPath,
      version: _dbVersion,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE IF NOT EXISTS children_cache (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');

        await db.execute('''
          CREATE TABLE IF NOT EXISTS dashboard_sections (
            cache_key TEXT PRIMARY KEY,
            student_id TEXT NOT NULL,
            month TEXT NOT NULL,
            view_name TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');

        await db.execute('''
          CREATE INDEX IF NOT EXISTS idx_dashboard_student_month
          ON dashboard_sections (student_id, month)
        ''');

        await db.execute('''
          CREATE TABLE IF NOT EXISTS meta (
            k TEXT PRIMARY KEY,
            v TEXT NOT NULL
          )
        ''');
      },
    );
    return _db!;
  }

  static String buildSectionKey(String studentId, String month, String viewName) {
    return '${studentId.trim().toUpperCase()}::${month.trim()}::${viewName.trim().toLowerCase()}';
  }

  Future<List<ChildSummary>> getChildren() async {
    final db = await database;
    final rows = await db.query('children_cache', where: 'id = 1', limit: 1);
    if (rows.isEmpty) return const [];
    final raw = rows.first['payload_json']?.toString();
    if (raw == null || raw.isEmpty) return const [];
    final decoded = jsonDecode(raw);
    if (decoded is! List) return const [];
    return decoded
        .whereType<Map<String, dynamic>>()
        .map(ChildSummary.fromJson)
        .toList();
  }

  Future<void> putChildren(List<ChildSummary> children) async {
    final db = await database;
    final encoded = jsonEncode(children.map((c) => c.toJson()).toList());
    await db.insert(
      'children_cache',
      {
        'id': 1,
        'payload_json': encoded,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<CachedSectionRecord?> getSection(
    String studentId,
    String month,
    String viewName,
  ) async {
    final db = await database;
    final key = buildSectionKey(studentId, month, viewName);
    final rows = await db.query(
      'dashboard_sections',
      where: 'cache_key = ?',
      whereArgs: [key],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    final raw = rows.first['payload_json']?.toString();
    final updatedRaw = rows.first['updated_at']?.toString();
    if (raw == null || raw.isEmpty) return null;
    final decoded = jsonDecode(raw);
    if (decoded is! Map<String, dynamic>) return null;
    return CachedSectionRecord(
      payload: decoded,
      updatedAt: DateTime.tryParse(updatedRaw ?? '') ?? DateTime.now(),
    );
  }

  Future<Map<String, CachedSectionRecord>> getAllSectionsForStudentMonth(
    String studentId,
    String month,
  ) async {
    final db = await database;
    final rows = await db.query(
      'dashboard_sections',
      where: 'student_id = ? AND month = ?',
      whereArgs: [studentId.trim().toUpperCase(), month.trim()],
    );
    final result = <String, CachedSectionRecord>{};
    for (final row in rows) {
      final viewName = row['view_name']?.toString();
      final raw = row['payload_json']?.toString();
      final updatedRaw = row['updated_at']?.toString();
      if (viewName == null || raw == null || raw.isEmpty) continue;
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) continue;
      result[viewName] = CachedSectionRecord(
        payload: decoded,
        updatedAt: DateTime.tryParse(updatedRaw ?? '') ?? DateTime.now(),
      );
    }
    return result;
  }

  Future<void> putSection(
    String studentId,
    String month,
    String viewName,
    Map<String, dynamic> payload,
  ) async {
    final db = await database;
    final normStudent = studentId.trim().toUpperCase();
    final normMonth = month.trim();
    final normView = viewName.trim().toLowerCase();
    await db.insert(
      'dashboard_sections',
      {
        'cache_key': buildSectionKey(normStudent, normMonth, normView),
        'student_id': normStudent,
        'month': normMonth,
        'view_name': normView,
        'payload_json': jsonEncode(payload),
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<String?> getMeta(String key) async {
    final db = await database;
    final rows = await db.query(
      'meta',
      where: 'k = ?',
      whereArgs: [key],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return rows.first['v']?.toString();
  }

  Future<void> setMeta(String key, String value) async {
    final db = await database;
    await db.insert(
      'meta',
      {'k': key, 'v': value},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<void> clearAll() async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('children_cache');
      await txn.delete('dashboard_sections');
      await txn.delete('meta');
    });
  }
}
