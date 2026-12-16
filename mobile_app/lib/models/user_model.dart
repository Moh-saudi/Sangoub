import 'package:flutter/material.dart';

enum UserRole {
  employee, // قيمة دور متوافقة مع مخطط الحسابات الحالي
  restaurant, // شيف / مسؤول مطعم في الفود كورت
  courier, // مندوب توصيل
  admin, // مدير نظام (للإدارة عبر الويب فقط)
}

extension UserRoleExtension on UserRole {
  String get nameString {
    switch (this) {
      case UserRole.employee:
        return 'employee';
      case UserRole.restaurant:
        return 'restaurant';
      case UserRole.courier:
        return 'courier';
      case UserRole.admin:
        return 'admin';
    }
  }

  String get arabicTitle {
    switch (this) {
      case UserRole.employee:
        return 'عميل سنجوب';
      case UserRole.restaurant:
        return 'شيف المطعم';
      case UserRole.courier:
        return 'مندوب التوصيل';
      case UserRole.admin:
        return 'مدير النظام';
    }
  }

  String get arabicLabel => arabicTitle;

  IconData get icon {
    switch (this) {
      case UserRole.employee:
        return Icons.badge_rounded;
      case UserRole.restaurant:
        return Icons.restaurant_menu_rounded;
      case UserRole.courier:
        return Icons.two_wheeler_rounded;
      case UserRole.admin:
        return Icons.admin_panel_settings_rounded;
    }
  }

  static UserRole fromString(String? role) {
    switch (role?.toLowerCase()) {
      case 'restaurant':
      case 'chef':
        return UserRole.restaurant;
      case 'courier':
      case 'store_courier':
      case 'captain':
        return UserRole.courier;
      case 'admin':
        return UserRole.admin;
      case 'employee':
      default:
        return UserRole.employee;
    }
  }
}

class UserModel {
  final String id;
  final String name;
  final String email;
  final String phone;
  final UserRole role;
  final String? ministryName;
  final String? floor;
  final String? officeNumber;
  final double walletBalance;
  final String? avatarUrl;
  final String? storeId; // للشيف / مسؤول المتجر
  /// 'active' once the administration approved this courier account.
  final String? courierStatus;
  final Map<String, double>? coordinates;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  UserModel({
    required this.id,
    required this.name,
    required this.email,
    required this.phone,
    this.role = UserRole.employee,
    this.ministryName,
    this.floor,
    this.officeNumber,
    this.walletBalance = 0.0,
    this.avatarUrl,
    this.storeId,
    this.courierStatus,
    this.coordinates,
    this.createdAt,
    this.updatedAt,
  });

  bool get isAddressComplete =>
      (ministryName?.trim().isNotEmpty ?? false) &&
      (floor?.trim().isNotEmpty ?? false) &&
      (officeNumber?.trim().isNotEmpty ?? false) &&
      (phone.trim().isNotEmpty);

  String get ministry => ministryName ?? '';
  String get floorNumber => floor ?? '';
  String get roomNumber => officeNumber ?? '';

  UserModel copyWith({
    String? name,
    String? email,
    String? phone,
    UserRole? role,
    String? ministryName,
    String? floor,
    String? officeNumber,
    double? walletBalance,
    String? avatarUrl,
    String? storeId,
    Map<String, double>? coordinates,
  }) {
    return UserModel(
      id: id,
      name: name ?? this.name,
      email: email ?? this.email,
      phone: phone ?? this.phone,
      role: role ?? this.role,
      ministryName: ministryName ?? this.ministryName,
      floor: floor ?? this.floor,
      officeNumber: officeNumber ?? this.officeNumber,
      walletBalance: walletBalance ?? this.walletBalance,
      avatarUrl: avatarUrl ?? this.avatarUrl,
      storeId: storeId ?? this.storeId,
      courierStatus: courierStatus,
      coordinates: coordinates ?? this.coordinates,
      createdAt: createdAt,
      updatedAt: updatedAt,
    );
  }
}
