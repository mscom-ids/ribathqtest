import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';

import '../models/parent_models.dart';
import '../services/parent_repository.dart';
import '../widgets/status_widgets.dart';

class FinanceScreen extends StatefulWidget {
  final ParentRepository repository;

  const FinanceScreen({super.key, required this.repository});

  @override
  State<FinanceScreen> createState() => _FinanceScreenState();
}

class _FinanceScreenState extends State<FinanceScreen> {
  int _tab = 0; // 0 = Dues & Charges, 1 = Payment History

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      widget.repository.fetchFinance();
    });
  }

  static String _fmtInr(double amount) {
    final fmt = NumberFormat.currency(
      locale: 'en_IN',
      symbol: '₹',
      decimalDigits: amount % 1 == 0 ? 0 : 2,
    );
    return fmt.format(amount);
  }

  static String _fmtDate(String? raw) {
    if (raw == null || raw.trim().isEmpty) return '—';
    final dt = DateTime.tryParse(raw.trim());
    if (dt == null) return raw;
    return DateFormat('dd MMM yyyy').format(dt.toLocal());
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.repository,
      builder: (context, _) {
        final repo = widget.repository;
        final finance = repo.financeData ??
            FinanceSectionData(
              summary: repo.homeData?.financeSummary ?? const FinanceSummary(),
            );
        final summary = finance.summary;
        final child = repo.activeChild;
        final hasDue = summary.totalDue > 0;

        return Scaffold(
          backgroundColor: AppColors.surface,
          appBar: AppBar(
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            foregroundColor: AppColors.wineDeep,
            elevation: 0,
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Fees & Payments',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 17,
                    color: AppColors.wineDeep,
                  ),
                ),
                if (child != null)
                  Text(
                    '${child.name} (${child.admNo})',
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppColors.textMuted,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
              ],
            ),
            actions: [
              IconButton(
                onPressed: repo.isLoadingFinance
                    ? null
                    : () => repo.fetchFinance(force: true),
                icon: repo.isLoadingFinance
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.wine,
                        ),
                      )
                    : const Icon(Icons.refresh_rounded),
                tooltip: 'Refresh fees',
              ),
            ],
          ),
          body: Column(
            children: [
              SyncStatusStrip(
                isOffline: repo.isOffline,
                isSyncing: repo.isLoadingFinance,
                lastSyncedAt: repo.lastSyncedAt,
                error: repo.syncError,
                onRetry: () => repo.fetchFinance(force: true),
              ),
              const Divider(height: 1, color: AppColors.border),
              Expanded(
                child: RefreshIndicator(
                  onRefresh: () => repo.fetchFinance(force: true),
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
                    children: [
                      // Hero Balance Summary Card (Gradient reserved for key summary card)
                      Container(
                        padding: const EdgeInsets.all(18),
                        decoration: BoxDecoration(
                          gradient: AppColors.heroGradient,
                          borderRadius: BorderRadius.circular(20),
                          boxShadow: const [
                            BoxShadow(
                              color: Color(0x283A071B),
                              blurRadius: 16,
                              offset: Offset(0, 7),
                            ),
                          ],
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Expanded(
                                  child: Text(
                                    'Fee Account Summary',
                                    style: TextStyle(
                                      color: Color(0xFFF3DCDF),
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: hasDue
                                        ? AppColors.dangerSoft
                                        : AppColors.emeraldSoft,
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: Text(
                                    hasDue
                                        ? '${summary.openCount} PENDING'
                                        : 'ALL CLEAR',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w800,
                                      color: hasDue
                                          ? AppColors.danger
                                          : AppColors.emerald,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Text(
                              hasDue ? _fmtInr(summary.totalDue) : '₹0',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 30,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            Text(
                              hasDue
                                  ? 'Current outstanding balance'
                                  : 'No pending fee balance',
                              style: const TextStyle(
                                color: Color(0xFFF3DCDF),
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 16),
                            Row(
                              children: [
                                Expanded(
                                  child: _BalanceBox(
                                    label: 'Total Billed',
                                    value: _fmtInr(summary.totalFees),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: _BalanceBox(
                                    label: 'Total Paid',
                                    value: _fmtInr(summary.totalPaid),
                                  ),
                                ),
                              ],
                            ),
                            if (summary.creditBalance > 0) ...[
                              const SizedBox(height: 8),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Text(
                                  'Advance / Credit Balance: ${_fmtInr(summary.creditBalance)}',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      SegmentedButton<int>(
                        segments: [
                          ButtonSegment<int>(
                            value: 0,
                            label: Text('Charges (${finance.obligations.length})'),
                            icon: const Icon(Icons.receipt_long_outlined, size: 17),
                          ),
                          ButtonSegment<int>(
                            value: 1,
                            label: Text('Receipts (${finance.payments.length})'),
                            icon: const Icon(Icons.verified_outlined, size: 17),
                          ),
                        ],
                        selected: {_tab},
                        onSelectionChanged: (sel) =>
                            setState(() => _tab = sel.first),
                      ),
                      const SizedBox(height: 14),
                      if (repo.isLoadingFinance &&
                          finance.obligations.isEmpty &&
                          finance.payments.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 40),
                          child: Center(
                            child: CircularProgressIndicator(color: AppColors.wine),
                          ),
                        )
                      else if (_tab == 0) ...[
                        if (finance.obligations.isEmpty)
                          const EmptySectionCard(
                            icon: Icons.account_balance_wallet_outlined,
                            title: 'No fee charges recorded',
                            subtitle:
                                'Monthly fees and campus charges synced by admission number will appear here.',
                          )
                        else
                          ...finance.obligations.map(_buildObligationCard),
                      ] else ...[
                        if (finance.payments.isEmpty)
                          const EmptySectionCard(
                            icon: Icons.receipt_outlined,
                            title: 'No payments recorded yet',
                            subtitle:
                                'Receipts recorded at the institution counter will appear here automatically.',
                          )
                        else
                          ...finance.payments.map(
                            (payment) => _buildPaymentCard(
                              context,
                              payment,
                              child?.name ?? 'Student',
                              child?.admNo ?? repo.selectedStudentId ?? '',
                            ),
                          ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildObligationCard(FinanceObligationItem item) {
    final isSettled = item.balance <= 0 || item.status == 'settled';
    final isPartial = !isSettled && item.paidAmount > 0;
    final badgeBg = isSettled
        ? AppColors.emeraldSoft
        : isPartial
            ? const Color(0xFFFEF3C7)
            : AppColors.dangerSoft;
    final badgeFg = isSettled
        ? AppColors.emerald
        : isPartial
            ? const Color(0xFFB45309)
            : AppColors.danger;
    final badgeText = isSettled
        ? 'PAID'
        : isPartial
            ? 'PARTIAL'
            : 'DUE';

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isSettled ? AppColors.border : const Color(0xFFE7C5CE),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  item.description,
                  style: const TextStyle(
                    fontSize: 14.5,
                    fontWeight: FontWeight.w800,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(
                  color: badgeBg,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  badgeText,
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    color: badgeFg,
                  ),
                ),
              ),
            ],
          ),
          if (item.categoryName != null || item.month != null) ...[
            const SizedBox(height: 5),
            Text(
              [
                if (item.categoryName != null) item.categoryName!,
                if (item.month != null) 'Month: ${item.month}',
                if (item.dueDate != null) 'Due: ${_fmtDate(item.dueDate)}',
              ].join(' • '),
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textMuted,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: _AmountPill(
                  label: 'Fee',
                  value: _fmtInr(item.amount),
                  color: AppColors.textPrimary,
                ),
              ),
              Expanded(
                child: _AmountPill(
                  label: 'Paid',
                  value: _fmtInr(item.paidAmount),
                  color: AppColors.emerald,
                ),
              ),
              Expanded(
                child: _AmountPill(
                  label: 'Balance',
                  value: _fmtInr(item.balance),
                  color: item.balance > 0 ? AppColors.danger : AppColors.emerald,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentCard(
    BuildContext context,
    FinancePaymentItem payment,
    String studentName,
    String admNo,
  ) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => _openReceiptSheet(context, payment, studentName, admNo),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.emeraldSoft,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(
                  Icons.receipt_long_rounded,
                  color: AppColors.emerald,
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _fmtInr(payment.amount),
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '${_fmtDate(payment.date)} • ${payment.method.toUpperCase()}',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textMuted,
                      ),
                    ),
                    if (payment.receiptNumber != null)
                      Text(
                        'Receipt #${payment.receiptNumber}',
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: AppColors.wine,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: AppColors.wineSoft,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Text(
                  'Receipt',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: AppColors.wineDeep,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openReceiptSheet(
    BuildContext context,
    FinancePaymentItem payment,
    String studentName,
    String admNo,
  ) {
    final receiptText = [
      'RIBATHUL QURAN — FEE RECEIPT',
      if (payment.receiptNumber != null) 'Receipt No: ${payment.receiptNumber}',
      'Student: $studentName ($admNo)',
      'Date: ${_fmtDate(payment.date)}',
      'Amount Paid: ${_fmtInr(payment.amount)}',
      'Method: ${payment.method.toUpperCase()}',
      if (payment.accountName != null) 'Account: ${payment.accountName}',
      if (payment.allocations.isNotEmpty) ...[
        'Applied To:',
        ...payment.allocations
            .map((a) => ' - ${a.description}: ${_fmtInr(a.amount)}'),
      ],
      if (payment.notes != null) 'Notes: ${payment.notes}',
    ].join('\n');

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 22),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.emeraldSoft,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(
                        Icons.verified_rounded,
                        color: AppColors.emerald,
                        size: 20,
                      ),
                    ),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Text(
                        'Official Payment Receipt',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: AppColors.textPrimary,
                        ),
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _ReceiptLine('Student', '$studentName ($admNo)'),
                      _ReceiptLine(
                        'Receipt No',
                        payment.receiptNumber ?? payment.id,
                      ),
                      _ReceiptLine('Date', _fmtDate(payment.date)),
                      _ReceiptLine('Method', payment.method.toUpperCase()),
                      if (payment.accountName != null)
                        _ReceiptLine('Account', payment.accountName!),
                      const Divider(height: 18, color: AppColors.border),
                      Row(
                        children: [
                          const Text(
                            'Total Paid',
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              color: AppColors.textPrimary,
                            ),
                          ),
                          const Spacer(),
                          Text(
                            _fmtInr(payment.amount),
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w900,
                              color: AppColors.emerald,
                            ),
                          ),
                        ],
                      ),
                      if (payment.allocations.isNotEmpty) ...[
                        const Divider(height: 18, color: AppColors.border),
                        const Text(
                          'Applied Towards',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            color: AppColors.textMuted,
                          ),
                        ),
                        const SizedBox(height: 6),
                        ...payment.allocations.map(
                          (alloc) => Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    alloc.description,
                                    style: const TextStyle(
                                      fontSize: 12.5,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                ),
                                Text(
                                  _fmtInr(alloc.amount),
                                  style: const TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                      if (payment.notes != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          'Notes: ${payment.notes}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                FilledButton.icon(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: receiptText));
                    if (!ctx.mounted) return;
                    Navigator.of(ctx).pop();
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Receipt details copied to clipboard'),
                      ),
                    );
                  },
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.wineDeep,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  icon: const Icon(Icons.copy_rounded, size: 18),
                  label: const Text(
                    'Copy Receipt Summary',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _BalanceBox extends StatelessWidget {
  final String label;
  final String value;

  const _BalanceBox({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(
              color: Color(0xFFF3DCDF),
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 15,
              fontWeight: FontWeight.w800,
            ),
          ),
        ],
      ),
    );
  }
}

class _AmountPill extends StatelessWidget {
  final String label;
  final String value;
  final Color color;

  const _AmountPill({
    required this.label,
    required this.value,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: AppColors.textMuted,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: TextStyle(
            fontSize: 13.5,
            fontWeight: FontWeight.w800,
            color: color,
          ),
        ),
      ],
    );
  }
}

class _ReceiptLine extends StatelessWidget {
  final String label;
  final String value;

  const _ReceiptLine(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 90,
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: AppColors.textMuted,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                color: AppColors.textPrimary,
              ),
              textAlign: TextAlign.right,
            ),
          ),
        ],
      ),
    );
  }
}
