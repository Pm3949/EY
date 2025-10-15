# backend/config.py

class LoanConfig:
    """Configuration for loan parameters"""
    MIN_LOAN_AMOUNT = 75000
    MAX_LOAN_SALARIED_SUPER_CAT_A = 3500000
    MAX_LOAN_CAT_A = 2500000
    MAX_LOAN_LOW_INCOME = 300000
    
    MIN_SALARY_SUPER_CAT = 15000
    MIN_SALARY_CAT_B_C = 20000
    
    MIN_AGE = 18
    MAX_AGE = 65
    MIN_AGE_SALARIED = 21
    MAX_AGE_SALARIED = 60
    MIN_AGE_SELF_EMPLOYED = 25
    
    MIN_CREDIT_SCORE = 700

    # FOIR thresholds (monthly salary -> allowed FOIR)
    FOIR_THRESHOLDS = [
        (25000, 0.50),
        (50000, 0.60),
        (75000, 0.65),
        (float("inf"), 0.70),
    ]
