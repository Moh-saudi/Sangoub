import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class PrivacyPolicyScreen extends StatelessWidget {
  const PrivacyPolicyScreen({super.key});

  static const List<Map<String, String>> _policySections = [
    {
      'title': 'Personal Contact Information',
      'titleAr': 'معلومات الاتصال الشخصية',
      'content':
          'تُستخدم بيانات الحساب التي تقدمها، مثل الاسم والبريد الإلكتروني ورقم الهاتف، لإدارة حسابك والتواصل بشأن الطلبات والخدمات التي تطلبها.',
    },
    {
      'title': 'Use of your information',
      'titleAr': 'استخدام معلوماتك وبياناتك',
      'content':
          'تُستخدم بيانات الطلب والعنوان الذي تختاره لمعالجة مشترياتك وتوصيلها وإظهار حالة الطلب وإرسال إشعارات الخدمة.',
    },
    {
      'title': 'Your Email Address',
      'titleAr': 'عنوان بريدك الإلكتروني',
      'content':
          'يُستخدم بريدك الإلكتروني لتسجيل الدخول وإدارة الحساب ورسائل الخدمة التي تتعلق به، مثل استعادة كلمة المرور عند طلبها.',
    },
    {
      'title': 'ATM, Credit Cards and Payment Information',
      'titleAr': 'معلومات الدفع والبطاقات البنكية',
      'content':
          'تُعالج المدفوعات الإلكترونية من خلال مزود الدفع المعروض عند إتمام الطلب. راجع شاشة الدفع لمعرفة خيارات الدفع المتاحة للطلب.',
    },
    {
      'title': 'Order Placement Information',
      'titleAr': 'بيانات تنفيذ وتوصيل الطلبات',
      'content':
          'تتضمن بيانات التنفيذ المنتجات والكميات والعنوان الذي اخترته ومعلومات الحالة اللازمة لتجهيز الطلب وتوصيله.',
    },
    {
      'title': 'Navigation and Click stream Data',
      'titleAr': 'بيانات التصفح والموقع الجغرافي (GPS)',
      'content':
          'يطلب التطبيق إذن الموقع عند استخدام اختيار العنوان على الخريطة. يمكنك إدخال موقعك أو تحديده يدوياً، ويُستخدم العنوان الذي تختاره للتوصيل.',
    },
    {
      'title': 'We May Use Advertising Companies to Serve Ads For Us',
      'titleAr': 'الإعلانات والعروض الترويجية المعتمدة',
      'content':
          'قد يعرض التطبيق منتجات وعروضاً يضيفها المتجر أو يديرها فريق سنجوب ضمن تجربة التسوق.',
    },
    {
      'title': 'Marketing',
      'titleAr': 'التسويق والنشرات الإخبارية',
      'content':
          'يمكنك مراجعة تفضيلات الإشعارات والعروض من إعدادات التطبيق. إشعارات الخدمة المتعلقة بالطلبات منفصلة عن العروض الترويجية.',
    },
    {
      'title': 'Do We Disclose Your Personal Information?',
      'titleAr': 'هل نكشف عن معلوماتك الشخصية؟',
      'content':
          'تُستخدم بيانات الطلب والعنوان من الخدمات اللازمة لتشغيل التطبيق وتجهيز الطلب وتوصيله ومعالجة الدفع عند اختيار الدفع الإلكتروني.',
    },
    {
      'title': 'How to Delete your Account',
      'titleAr': 'كيفية حذف حسابك وبياناتك',
      'content':
          'إذا لم يظهر خيار حذف الحساب أو تعذر استخدامه، تواصل مع دعم سنجوب لطلب المساعدة في إدارة حسابك وبياناته.',
    },
    {
      'title': 'How Is Personally Identifiable Information Disclosed?',
      'titleAr': 'معايير حماية وأمان البيانات الشخصية',
      'content':
          'تُدار بيانات الحساب والطلبات عبر الخدمات المتصلة بالتطبيق. لا تُدخل بيانات البطاقة البنكية داخل حقول التطبيق؛ أكمل الدفع من خلال واجهة مزود الدفع.',
    },
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back_ios_new_rounded,
            color: Colors.black,
            size: 20,
          ),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Text(
          'Privacy policy',
          style: GoogleFonts.cairo(
            fontSize: 18,
            fontWeight: FontWeight.bold,
            color: Colors.black,
          ),
        ),
        centerTitle: false,
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        physics: const BouncingScrollPhysics(),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Privacy Policy',
              style: GoogleFonts.cairo(
                fontSize: 24,
                fontWeight: FontWeight.bold,
                color: Colors.black,
              ),
            ),
            const SizedBox(height: 16),
            ..._policySections.map((sec) => _buildAccordionCard(sec)),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }

  Widget _buildAccordionCard(Map<String, String> sec) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Theme(
        data: ThemeData().copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          iconColor: const Color(0xFFEA580C),
          collapsedIconColor: const Color(0xFFEA580C),
          tilePadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          title: Text(
            sec['title'] ?? '',
            style: GoogleFonts.cairo(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: const Color(0xFF1E293B),
            ),
          ),
          subtitle: Text(
            sec['titleAr'] ?? '',
            style: GoogleFonts.cairo(
              fontSize: 11,
              color: const Color(0xFF64748B),
            ),
          ),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: Text(
                sec['content'] ?? '',
                style: GoogleFonts.cairo(
                  fontSize: 13,
                  color: const Color(0xFF475569),
                  height: 1.6,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
